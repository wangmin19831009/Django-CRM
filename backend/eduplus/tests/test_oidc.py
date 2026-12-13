import base64
import hashlib
import json
import time
from io import BytesIO
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from django.core.cache import cache
from django.db import IntegrityError
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from common.models import Profile, User
from common.serializer import OrgAwareRefreshToken
from common.throttles import EduplusStartGlobalThrottle, EduplusStartIPThrottle
from eduplus.models import EduplusIdentity
from eduplus.oidc import NO_ACCESS, _jwks

START = "/api/auth/eduplus/start/"
CALLBACK = "/api/auth/eduplus/callback/"


@pytest.fixture(scope="module")
def key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def idp(integration, key, request):
    common = {
        "sub": "owner",
        "iss": integration.EDUPLUS_ISSUER,
        "exp": int(time.time()) + 300,
    }
    claims = {
        "id_token": common
        | {
            "aud": ["other", "north-client"],
            "email": "Owner@Example.org",
            "email_verified": True,
        },
        "access_token": common
        | {
            "tid": 12,
            "azp": "north-client",
            "aud": "api",
            "eit": "adm",
            "realm_access": {"roles": ["admin"]},
        },
    }
    jwk = jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key(), as_dict=True)
    jwk.update(kid="local", alg="RS256", use="sig")
    _jwks.cache_clear()

    def sign():
        invalid = getattr(request, "param", None)
        tokens = {
            name: jwt.encode(data, key, algorithm="RS256", headers={"kid": "local"})
            for name, data in claims.items()
        }
        if invalid == "unsigned":
            tokens["id_token"] = jwt.encode(
                claims["id_token"], None, algorithm="none", headers={"kid": "local"}
            )
        if invalid == "forged":
            other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
            tokens["access_token"] = jwt.encode(
                claims["access_token"],
                other_key,
                algorithm="RS256",
                headers={"kid": "local"},
            )
        return tokens

    with (
        patch("eduplus.oidc.requests.post") as post,
        patch("urllib.request.OpenerDirector.open") as fetch,
    ):
        fetch.return_value = BytesIO(json.dumps({"keys": [jwk]}).encode())
        post.return_value.status_code = 200
        post.return_value.json.side_effect = sign
        yield claims, post, fetch
    _jwks.cache_clear()


@pytest.fixture
def login(client, tenant, integration, idp, created):
    response = client.post(START, {"tenant_code": "north"})
    assert response.status_code == 200
    url = urlsplit(response.json()["authorize_url"])
    assert (
        url._replace(query="").geturl()
        == integration.EDUPLUS_ISSUER + "/protocol/openid-connect/auth"
    )
    query = {k: v[0] for k, v in parse_qs(url.query).items()}
    assert query["client_id"] == "north-client"
    assert query["response_type"] == "code"
    assert query["scope"] == "openid profile email"
    assert query["redirect_uri"] == integration.EDUPLUS_OIDC_REDIRECT_URI
    assert query["code_challenge_method"] == "S256"
    params = {
        "code": "test-code",
        "state": query["state"],
        "login_ticket": response.json()["login_ticket"],
    }
    claims, post, fetch = idp
    claims["id_token"]["nonce"] = query["nonce"]

    def callback(*, skip_exchange=False, **changes):
        result = client.post(
            CALLBACK, params | changes, content_type="application/json"
        )
        if skip_exchange:
            post.assert_not_called()
        else:
            assert (
                post.call_args.args[0]
                == integration.EDUPLUS_ISSUER + "/protocol/openid-connect/token"
            )
            assert not post.call_args.kwargs["allow_redirects"]
            form = post.call_args.kwargs["data"]
            assert form["client_secret"] == created["oauth_client"]["client_secret"]
            assert form["client_id"] == "north-client"
            assert form["code"] == "test-code"
            assert form["redirect_uri"] == integration.EDUPLUS_OIDC_REDIRECT_URI
            challenge = hashlib.sha256(form["code_verifier"].encode()).digest()
            assert (
                base64.urlsafe_b64encode(challenge).decode().rstrip("=")
                == query["code_challenge"]
            )
            assert fetch.call_count == 1
            assert (
                fetch.call_args.args[0].full_url
                == integration.EDUPLUS_ISSUER + "/protocol/openid-connect/certs"
            )
        return result

    return claims, callback


def test_removed_workbench_endpoint(client):
    assert client.post("/api/auth/eduplus/handoff/").status_code == 404


def test_login_scoped_to_local_role(login, tenant):
    profile = Profile.objects.get()
    profile.role = "USER"
    profile.save()
    claims, callback = login
    response = callback()
    assert response.status_code == 200
    data = response.json()
    assert data["user"] == {"email": "owner@example.org", "id": str(profile.user_id)}
    assert data["org"]["id"] == str(tenant.org_id)
    assert data["org"]["role"] == "USER"
    for token in (
        AccessToken(data["access_token"]),
        RefreshToken(data["refresh_token"]),
    ):
        assert token["org_id"] == str(tenant.org_id)
        assert token["user_id"] == str(profile.user_id)
        assert token["role"] == "USER"
    assert Profile.objects.get().role == "USER"


@pytest.mark.parametrize("idp", ["unsigned", "forged"], indirect=True)
def test_reject_invalid_signature(member_login, idp, tenant):
    _, exchange = member_login
    user = User.objects.create_user(email="member@example.org")
    Profile.objects.create(user=user, org=tenant.org)
    assert exchange().status_code == 401
    assert not EduplusIdentity.objects.filter(user=user).exists()


@pytest.mark.parametrize(
    ("token", "field", "value"),
    [
        ("id_token", "iss", "wrong"),
        ("access_token", "iss", "wrong"),
        ("id_token", "aud", "wrong"),
        ("id_token", "nonce", "wrong"),
        ("id_token", "nonce", None),
        ("access_token", "azp", "wrong"),
        ("access_token", "tid", 13),
        ("access_token", "tid", "12"),
        ("access_token", "tid", None),
        ("id_token", "tid", 13),
        ("access_token", "sub", "other"),
        ("id_token", "exp", 0),
        ("access_token", "exp", None),
    ],
)
def test_reject_wrong_claims(login, token, field, value):
    claims, callback = login
    if value is None:
        claims[token].pop(field)
    else:
        claims[token][field] = value
    assert callback().status_code == 401
    assert not User.objects.get().last_login


@pytest.mark.parametrize("problem", ["unknown", "inactive", "disabled", "no_profile"])
def test_missing_access(login, problem):
    claims, callback = login
    if problem == "unknown":
        for token in claims.values():
            token["sub"] = "stranger"
            token["email"] = User.objects.get().email
    elif problem == "inactive":
        Profile.objects.update(is_active=False)
    elif problem == "disabled":
        User.objects.update(is_active=False)
    else:
        Profile.objects.all().delete()
    result = callback()
    assert result.status_code == 403
    assert result.json()["error"] == (
        "Your EduPlus account is not a member of this organization in EPCRM. "
        "Ask an organization administrator to add you."
    )
    assert EduplusIdentity.objects.count() == User.objects.count() == 1
    assert Profile.objects.count() == (0 if problem == "no_profile" else 1)


@pytest.mark.parametrize("problem", ["unverified", "taken", "not_placeholder"])
def test_email_does_not_link_accounts(login, problem):
    claims, callback = login
    if problem == "unverified":
        claims["id_token"]["email_verified"] = False
    elif problem == "taken":
        User.objects.create_user(email="Owner@example.org")
    else:
        User.objects.update(email="kept@example.org")
    user = EduplusIdentity.objects.get().user
    assert callback().json()["user"] == {"id": str(user.pk), "email": user.email}


def test_ticket_state_and_age(login):
    _, callback = login
    assert callback(state="other", skip_exchange=True).status_code == 400
    assert callback(login_ticket="tampered", skip_exchange=True).status_code == 400
    with patch("django.core.signing.time.time", return_value=time.time() + 601):
        assert callback(skip_exchange=True).status_code == 400


def test_check_subscription_before_exchange(login, client, lifecycle):
    _, callback = login
    unknown = client.post(START, {"tenant_code": "unknown"})
    assert lifecycle("suspended", "suspended", 110).status_code == 200
    blocked = client.post(START, {"tenant_code": "north"})
    assert blocked.status_code == unknown.status_code == 403
    assert blocked.json() == unknown.json()
    assert callback(skip_exchange=True).status_code == 403


@pytest.fixture
def start(client, settings):
    settings.CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "eduplus-start-test",
        }
    }
    cache.clear()

    def lookup(code, ip="198.51.100.1", **headers):
        return client.post(START, {"tenant_code": code}, REMOTE_ADDR=ip, **headers)

    yield lookup
    cache.clear()


@pytest.mark.parametrize(
    "condition",
    [
        "unsubscribed",
        "suspended",
        "terminated",
        "expired",
        "inactive",
        "wrong_app",
        "revoked",
    ],
)
def test_start_refuses_unavailable_organizations_identically(start, tenant, condition):
    assert start("north").status_code == 200
    if condition in {"suspended", "terminated"}:
        tenant.subscription_status = condition
        tenant.save(update_fields=["subscription_status"])
    elif condition == "unsubscribed":
        tenant.subscription_status = ""
        tenant.save(update_fields=["subscription_status"])
    elif condition == "expired":
        tenant.expires_at = timezone.now()
        tenant.save(update_fields=["expires_at"])
    elif condition == "inactive":
        tenant.org.is_active = False
        tenant.org.save(update_fields=["is_active"])
    elif condition == "wrong_app":
        tenant.app_id += 1
        tenant.save(update_fields=["app_id"])
    else:
        tenant.clients.update(status="revoked")

    unknown = start("unknown")
    unavailable = start("north")
    assert unavailable.status_code == unknown.status_code == 403
    assert (
        unavailable.json()
        == unknown.json()
        == {
            "error": (
                "We could not open that organization. "
                "Check the code, or ask your organization administrator."
            )
        }
    )


def test_start_limits_by_client_before_global_budget(start, tenant, monkeypatch):
    monkeypatch.setattr(
        EduplusStartIPThrottle, "THROTTLE_RATES", {"eduplus_start_ip": "2/minute"}
    )
    monkeypatch.setattr(
        EduplusStartGlobalThrottle,
        "THROTTLE_RATES",
        {"eduplus_start_global": "3/minute"},
    )

    assert start("north").status_code == 200
    assert start("unknown").status_code == 403
    refused = start("north")
    assert refused.status_code == 429
    assert 1 <= int(refused.headers["Retry-After"]) <= 60
    unknown = start("unknown")
    assert unknown.status_code == 429
    assert unknown.json() == refused.json()
    assert start("north", ip="198.51.100.2").status_code == 200
    assert start("north", ip="198.51.100.3").status_code == 429


@pytest.fixture
def member_login(login):
    claims, exchange = login
    for token in claims.values():
        token["sub"] = "new-member"
    claims["id_token"]["email"] = "Member@Example.org"
    return claims, exchange


def test_admin_invite_binds_once_then_uses_subject(member_login, client, tenant):
    claims, exchange = member_login
    admin = Profile.objects.get(org=tenant.org)
    token = OrgAwareRefreshToken.for_user_and_org(admin.user, tenant.org, admin)
    invite = client.post(
        "/api/users/",
        {"email": "member@example.org", "role": "USER"},
        HTTP_AUTHORIZATION=f"Bearer {token.access_token}",
        content_type="application/json",
    )
    assert invite.status_code == 201
    user = User.objects.get(email="member@example.org")
    assert not EduplusIdentity.objects.filter(user=user).exists()
    response = exchange()
    assert response.status_code == 200
    data = response.json()
    assert data["org"]["role"] == "USER"
    assert data["user"] == {"email": user.email, "id": str(user.pk)}
    assert EduplusIdentity.objects.get(sub="new-member").user == user

    other = User.objects.create_user(email="other@example.org")
    Profile.objects.create(user=other, org=tenant.org)
    claims["id_token"]["email"] = other.email
    assert exchange().json()["user"] == data["user"]
    assert not EduplusIdentity.objects.filter(user=other).exists()
    audit = tenant.org.security_audit_logs.get(event_type="EDUPLUS_IDENTITY_BOUND")
    assert audit.user == user and audit.org == tenant.org
    assert user.email not in audit.description and not audit.metadata
    assert User.objects.count() == Profile.objects.count() == 3


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("email_verified", False),
        ("email_verified", None),
        ("email_verified", "true"),
        ("email_verified", 1),
        ("email", None),
        ("email", "  "),
        ("email", 42),
    ],
)
def test_bind_requires_verified_id_token_email(member_login, tenant, field, value):
    claims, exchange = member_login
    user = User.objects.create_user(email="member@example.org")
    Profile.objects.create(user=user, org=tenant.org)
    if value is None:
        claims["id_token"].pop(field)
    else:
        claims["id_token"][field] = value
    claims["access_token"].update(email=user.email, email_verified=True)
    result = exchange(email=user.email, email_verified=True)
    assert result.status_code == 403 and result.json() == {"error": NO_ACCESS}
    assert not EduplusIdentity.objects.filter(user=user).exists()


@pytest.mark.parametrize(
    "problem",
    [
        "unknown",
        "no_profile",
        "other_org",
        "inactive",
        "disabled",
        "app",
        "bound",
        "ambiguous",
    ],
)
def test_bind_requires_one_eligible_member(member_login, tenant, org_b, problem):
    _, exchange = member_login
    if problem != "unknown":
        user = User.objects.create_user(
            email="member@example.org", is_active=problem != "disabled"
        )
        if problem != "no_profile":
            Profile.all_objects.create(
                user=user,
                org=org_b if problem == "other_org" else tenant.org,
                is_active=problem != "inactive",
                is_app=problem == "app",
            )
        if problem == "bound":
            EduplusIdentity.objects.create(user=user, sub="original")
        elif problem == "ambiguous":
            duplicate = User.objects.create(email="MEMBER@example.org")
            Profile.objects.create(user=duplicate, org=tenant.org)

    managers = (User.objects, Profile.all_objects, EduplusIdentity.objects)
    counts = [manager.count() for manager in managers]
    result = exchange()
    assert result.status_code == 403 and result.json() == {"error": NO_ACCESS}
    assert [manager.count() for manager in managers] == counts
    assert not EduplusIdentity.objects.filter(sub="new-member").exists()
    assert not tenant.org.security_audit_logs.filter(
        event_type="EDUPLUS_IDENTITY_BOUND"
    ).exists()


def test_bound_subject_without_membership_cannot_fall_back_to_email(
    member_login, tenant
):
    _, exchange = member_login
    original = User.objects.create_user(email="original@example.org")
    EduplusIdentity.objects.create(user=original, sub="new-member")
    user = User.objects.create_user(email="member@example.org")
    Profile.objects.create(user=user, org=tenant.org)
    assert exchange().status_code == 403
    assert EduplusIdentity.objects.get(sub="new-member").user == original


def test_binding_race_denies_login(member_login, tenant):
    _, exchange = member_login
    user = User.objects.create_user(email="member@example.org")
    Profile.objects.create(user=user, org=tenant.org)
    with patch.object(EduplusIdentity.objects, "create", side_effect=IntegrityError):
        result = exchange()
    assert result.status_code == 403 and result.json() == {"error": NO_ACCESS}
    assert not EduplusIdentity.objects.filter(user=user).exists()
    assert not tenant.org.security_audit_logs.filter(
        event_type="EDUPLUS_IDENTITY_BOUND"
    ).exists()
