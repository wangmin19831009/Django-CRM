import base64
import hashlib
import secrets
from functools import lru_cache
from urllib.parse import urlencode

import jwt
import requests
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response

from common.audit_log import audit_log
from common.models import Profile, User
from common.serializer import OrgAwareRefreshToken
from common.throttles import (
    EduplusStartGlobalThrottle,
    EduplusStartIPThrottle,
    FirstRefusalThrottleMixin,
)
from common.views.auth_views import AuthOrgSerializer, _org_payload
from eduplus.access import EduplusEndpoint, subscribed_orgs
from eduplus.models import EduplusClient, EduplusIdentity
from eduplus.payloads import Text

TICKET_SALT = "eduplus.oidc.login"
NO_ACCESS = _(
    "Your EduPlus account is not a member of this organization in EPCRM. "
    "Ask an organization administrator to add you."
)
UNAVAILABLE = _(
    "We could not open that organization. "
    "Check the code, or ask your organization administrator."
)


def _client(**lookup):
    try:
        return EduplusClient.objects.select_related("tenant__org").get(
            tenant__org__in=subscribed_orgs(), status="active", **lookup
        )
    except (EduplusClient.DoesNotExist, EduplusClient.MultipleObjectsReturned):
        return None


def _endpoint(name):
    return f"{settings.EDUPLUS_ISSUER.rstrip('/')}/protocol/openid-connect/{name}"


class EduplusStart(serializers.Serializer):
    tenant_code = Text()


class EduplusCallback(serializers.Serializer):
    code = Text(4096)
    state = Text()
    login_ticket = Text(4096)


def _base64url(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode()


class StartView(FirstRefusalThrottleMixin, EduplusEndpoint):
    throttle_classes = [EduplusStartIPThrottle, EduplusStartGlobalThrottle]

    @extend_schema(
        request=EduplusStart,
        responses={
            200: inline_serializer(
                name="EduplusAuthorization",
                fields={
                    "authorize_url": serializers.URLField(),
                    "login_ticket": serializers.CharField(),
                },
            )
        },
    )
    def post(self, request):
        data = EduplusStart(data=request.data)
        data.is_valid(raise_exception=True)
        client = _client(tenant__tenant_code=data.validated_data["tenant_code"])
        if not client:
            return Response({"error": UNAVAILABLE}, status=403)
        state = secrets.token_urlsafe(32)
        nonce = secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(48)
        digest = hashlib.sha256(verifier.encode()).digest()
        params = urlencode(
            {
                "response_type": "code",
                "client_id": client.client_id,
                "redirect_uri": settings.EDUPLUS_OIDC_REDIRECT_URI,
                "scope": "openid profile email",
                "state": state,
                "nonce": nonce,
                "code_challenge_method": "S256",
                "code_challenge": _base64url(digest),
            }
        )
        signed = signing.dumps(
            {
                "state": state,
                "nonce": nonce,
                "code_verifier": verifier,
                "tenant_id": client.tenant.tenant_id,
                "client_id": client.client_id,
            },
            salt=TICKET_SALT,
        )
        ticket = (
            Fernet(settings.EDUPLUS_CREDENTIAL_KEY).encrypt(signed.encode()).decode()
        )
        return Response(
            {
                "authorize_url": f"{_endpoint('auth')}?{params}",
                "login_ticket": ticket,
            },
            headers={"Cache-Control": "no-store"},
        )


@lru_cache(maxsize=1)
def _jwks(uri):
    return jwt.PyJWKClient(uri, timeout=5)


def decode_token(token, *, audience=None):
    key = _jwks(_endpoint("certs")).get_signing_key_from_jwt(token)
    return jwt.decode(
        token,
        key.key,
        algorithms=["RS256"],
        issuer=settings.EDUPLUS_ISSUER,
        audience=audience,
        options={"require": ["exp", "iss", "sub"], "verify_aud": audience is not None},
    )


def _validate_tokens(client, tokens, expected_nonce):
    identity = decode_token(tokens["id_token"], audience=client.client_id)
    access = decode_token(tokens["access_token"])
    if (
        identity.get("nonce") != expected_nonce
        or not identity["sub"].strip()
        or len(identity["sub"]) > 230
        or access["sub"] != identity["sub"]
        or access.get("azp") != client.client_id
        or type(access.get("tid")) is not int
        or access["tid"] != client.tenant.tenant_id
        or type(identity.get("tid", access["tid"])) is not int
        or identity.get("tid", access["tid"]) != access["tid"]
    ):
        raise jwt.InvalidTokenError()
    return identity


def _verified_email(claims):
    email = claims.get("email")
    if claims.get("email_verified") is True and isinstance(email, str):
        return email.strip()
    return None


def _update_email(user, claims):
    email = _verified_email(claims)
    if not email or user.email != EduplusIdentity.placeholder(claims["sub"]):
        return
    email = email.lower()
    try:
        validate_email(email)
    except ValidationError:
        return
    if len(email) > 254 or User.objects.filter(email__iexact=email).exists():
        return
    try:
        with transaction.atomic():
            User.objects.filter(pk=user.pk, email=user.email).update(email=email)
    except IntegrityError:
        # Another account claimed the address during sign-in.
        pass
    user.refresh_from_db(fields=["email"])


def _login_profile(org, claims, request):
    profiles = Profile.objects.select_related("user").filter(
        org=org, is_active=True, user__is_active=True
    )
    sub = claims["sub"]
    identity = EduplusIdentity.objects.filter(sub=sub).first()
    if identity:
        return profiles.filter(user_id=identity.user_id).first()

    email = _verified_email(claims)
    if not email:
        return None
    try:
        with transaction.atomic():
            user = User.objects.select_for_update().get(email__iexact=email)
            profile = profiles.select_for_update().get(user=user)
            if EduplusIdentity.objects.filter(user=user).exists():
                return None
            EduplusIdentity.objects.create(user=user, sub=sub)
            audit_log.eduplus_identity_bound(user, org, request)
    except (
        User.DoesNotExist,
        User.MultipleObjectsReturned,
        Profile.DoesNotExist,
        IntegrityError,
    ):
        return None
    return profile


def _login(request, client, *, expected_nonce, data):
    try:
        response = requests.post(
            _endpoint("token"), data=data, timeout=5, allow_redirects=False
        )
        if response.status_code != 200:
            raise jwt.InvalidTokenError()
        claims = _validate_tokens(client, response.json(), expected_nonce)
    except (requests.RequestException, jwt.PyJWKClientConnectionError):
        return Response({"error": _("Could not reach EduPlus.")}, status=502)
    except (jwt.PyJWTError, ValueError, KeyError, TypeError):
        return Response({"error": _("Invalid EduPlus login.")}, status=401)

    org = client.tenant.org
    if not _client(pk=client.pk):
        return Response({"error": UNAVAILABLE}, status=403)
    profile = _login_profile(org, claims, request)
    if not profile:
        return Response({"error": NO_ACCESS}, status=403)
    user = profile.user
    _update_email(user, claims)
    user.last_login = timezone.now()
    user.save(update_fields=["last_login"])
    token = OrgAwareRefreshToken.for_user_and_org(user, org, profile)
    audit_log.login_success(user, org, request)
    return Response(
        {
            "access_token": str(token.access_token),
            "refresh_token": str(token),
            "user": {"id": str(user.pk), "email": user.email},
            "org": _org_payload(org, profile),
        },
        headers={"Cache-Control": "no-store"},
    )


LOGIN_RESPONSE = inline_serializer(
    name="EduplusLogin",
    fields={
        "access_token": serializers.CharField(),
        "refresh_token": serializers.CharField(),
        "user": inline_serializer(
            name="EduplusUser",
            fields={
                "id": serializers.UUIDField(),
                "email": serializers.EmailField(),
            },
        ),
        "org": AuthOrgSerializer(),
    },
)


class CallbackView(EduplusEndpoint):
    @extend_schema(request=EduplusCallback, responses={200: LOGIN_RESPONSE})
    def post(self, request):
        data = EduplusCallback(data=request.data)
        data.is_valid(raise_exception=True)
        params = data.validated_data
        try:
            signed = Fernet(settings.EDUPLUS_CREDENTIAL_KEY).decrypt(
                params["login_ticket"].encode()
            )
            ticket = signing.loads(signed.decode(), salt=TICKET_SALT, max_age=600)
            if not secrets.compare_digest(
                ticket["state"].encode(), params["state"].encode()
            ):
                raise signing.BadSignature()
        except (InvalidToken, signing.BadSignature):
            return Response(
                {"error": _("Invalid or expired login. Please start again.")},
                status=400,
            )

        client = _client(
            tenant__tenant_id=ticket["tenant_id"], client_id=ticket["client_id"]
        )
        if not client:
            return Response({"error": UNAVAILABLE}, status=403)
        return _login(
            request,
            client,
            expected_nonce=ticket["nonce"],
            data={
                "grant_type": "authorization_code",
                "client_id": client.client_id,
                "client_secret": client.get_secret(),
                "redirect_uri": settings.EDUPLUS_OIDC_REDIRECT_URI,
                "code": params["code"],
                "code_verifier": ticket["code_verifier"],
            },
        )
