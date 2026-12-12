import time

import jwt
import pytest
from asgiref.sync import async_to_sync
from django.apps import apps
from django.core.exceptions import ImproperlyConfigured

from common.models import PersonalAccessToken, Profile
from common.serializer import OrgAwareRefreshToken
from crm_mcp.tests.conftest import http
from eduplus.models import EduplusTenant


@async_to_sync
async def status(bearer=None, **headers):
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    async with http(headers) as client:
        response = await client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "method": "ping", "id": 1},
            headers={"Accept": "application/json, text/event-stream"},
        )
        return response.status_code


@pytest.mark.parametrize("setting", ["EDUPLUS_MCP_RESOURCE", "EDUPLUS_MCP_AUDIENCE"])
def test_startup(config, setting):
    app = apps.get_app_config("crm_mcp")
    app.ready()
    setattr(config, setting, "")
    with pytest.raises(ImproperlyConfigured, match=setting):
        app.ready()
    config.EDUPLUS_ENABLED = False
    app.ready()
    assert status() == 404


@pytest.mark.parametrize(
    "changes",
    [
        {"aud": "wrong"},
        {"iss": "https://id.test/realms/other"},
        {"exp": 1},
        {"cnf": {"jkt": "bound"}},
        {"cnf": None},
        {"typ": "ID"},
        {"tid": "12"},
        {"tid": True},
        {"tid": 12.0},
        {"tid": 99},
        {"sub": "other"},
    ],
)
def test_invalid_access_token(token, changes):
    assert status(token(**changes)) == 401


def test_unsigned(config, member, idp):
    token = jwt.encode(
        {
            "aud": config.EDUPLUS_MCP_AUDIENCE,
            "iss": config.EDUPLUS_ISSUER,
            "exp": int(time.time()) + 200,
            "tid": 12,
            "sub": "owner",
        },
        None,
        algorithm="none",
        headers={"kid": "local"},
    )
    assert status(token) == 401


def test_native_credentials_rejected(member, idp):
    crm = OrgAwareRefreshToken.for_user_and_org(member.user, member.org, member)
    pat, _ = PersonalAccessToken.generate(member, "test")
    assert status(str(crm.access_token)) == 401
    assert status(pat) == 401
    assert status(Token=member.org.api_key) == 401


def test_subscription_and_membership(token, member):
    bearer = token(aud="crm-mcp")
    assert status(bearer) == 200
    tenants = EduplusTenant.objects.filter(org=member.org)
    tenants.update(subscription_status="suspended")
    assert status(bearer) == 401
    tenants.update(subscription_status="active")
    people = Profile.all_objects.filter(pk=member.pk)
    people.update(is_active=False)
    assert status(bearer) == 401
    people.update(is_active=True, is_app=True)
    assert status(bearer) == 401


def test_dns_rebinding(token):
    assert status(token(), Host="notallowed.test") == 421
    assert status(token(), Origin="https://notallowed.test") == 403
