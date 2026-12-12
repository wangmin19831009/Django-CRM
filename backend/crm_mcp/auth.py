import jwt
from asgiref.sync import sync_to_async
from django.conf import settings
from mcp.server.auth.provider import AccessToken, TokenVerifier
from pydantic import ConfigDict, Field

from common.models import Profile
from eduplus.access import subscribed_orgs
from eduplus.oidc import decode_token


class Principal(AccessToken):
    model_config = ConfigDict(arbitrary_types_allowed=True)
    profile: Profile = Field(exclude=True, repr=False)


class EduplusVerifier(TokenVerifier):
    async def verify_token(self, token: str) -> Principal | None:
        return await sync_to_async(self._verify, thread_sensitive=True)(token)

    def _verify(self, token):
        try:
            claims = decode_token(token, audience=settings.EDUPLUS_MCP_AUDIENCE)
        except (jwt.PyJWTError, ValueError, TypeError, OverflowError):
            return None
        tid = claims.get("tid")
        sub = claims["sub"]
        if (
            "cnf" in claims
            or claims.get("typ") in ("ID", "Refresh")
            or not isinstance(claims.get("azp", ""), str)
            or type(tid) is not int
            or not isinstance(sub, str)
            or not sub.strip()
            or "\x00" in sub
            or len(sub) > 230
        ):
            return None
        try:
            # Profile.objects excludes app members. Neither lookup binds new identities.
            profile = Profile.objects.select_related("user", "org").get(
                org__in=subscribed_orgs().filter(eduplus_tenant__tenant_id=tid),
                user__eduplusidentity__sub=sub,
                user__is_active=True,
                is_active=True,
            )
        except (Profile.DoesNotExist, Profile.MultipleObjectsReturned):
            return None

        return Principal(
            token=token,
            client_id=claims.get("azp") or "",
            subject=sub,
            claims={"iss": claims["iss"], "tid": tid},
            expires_at=int(claims["exp"]),
            scopes=[],
            resource=settings.EDUPLUS_MCP_AUDIENCE,
            profile=profile,
        )
