from contextlib import asynccontextmanager

import httpx2
import pytest
from asgiref.sync import async_to_sync
from asgiref.testing import ApplicationCommunicator
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from crm.asgi import build_application
from eduplus.models import EduplusIdentity, EduplusTenant
from eduplus.tests.conftest import integration  # noqa: F401
from eduplus.tests.test_oidc import idp, key  # noqa: F401


@pytest.fixture(autouse=True)
def config(settings, transactional_db):
    # Real request lifecycle signals close connections, including a TestCase's
    # wrapping transaction on PostgreSQL. Run in autocommit like the server.
    settings.ALLOWED_HOSTS = ["crm.test", "testserver"]
    settings.EDUPLUS_MCP_RESOURCE = "https://crm.test/mcp"
    settings.EDUPLUS_MCP_AUDIENCE = "crm-mcp"
    return settings


@pytest.fixture
def member(config, user_profile):
    EduplusTenant.objects.create(
        org=user_profile.org,
        tenant_id=12,
        tenant_code="north",
        app_id=config.EDUPLUS_APP_ID,
        subscription_id=25,
        subscription_status="active",
        status_event_ts=100,
    )
    EduplusIdentity.objects.create(user=user_profile.user, sub="owner")
    return user_profile


@pytest.fixture
def token(config, idp, member):  # noqa: F811
    claims, post, _ = idp

    def sign(**changes):
        claims["access_token"].update(aud=["other", config.EDUPLUS_MCP_AUDIENCE])
        claims["access_token"].update(changes)
        return post.return_value.json()["access_token"]

    return sign


@asynccontextmanager
async def http(headers=None):
    app = build_application()
    lifespan = ApplicationCommunicator(app, {"type": "lifespan"})
    await lifespan.send_input({"type": "lifespan.startup"})
    assert (await lifespan.receive_output())["type"] == "lifespan.startup.complete"
    try:
        async with httpx2.AsyncClient(
            base_url="https://crm.test",
            transport=httpx2.ASGITransport(app=app),
            headers=headers,
        ) as client:
            yield client
    finally:
        await lifespan.send_input({"type": "lifespan.shutdown"})
        assert (await lifespan.receive_output())["type"] == "lifespan.shutdown.complete"
        await lifespan.wait()


@asynccontextmanager
async def session(token, **headers):
    async with (
        http({"Authorization": f"Bearer {token}", **headers}) as client,
        streamable_http_client("https://crm.test/mcp", http_client=client) as streams,
        ClientSession(*streams, read_timeout_seconds=8) as sdk,
    ):
        yield sdk


@pytest.fixture
def call(token):
    @async_to_sync
    async def run(name, **arguments):
        async with session(token()) as sdk:
            await sdk.initialize()
            return await sdk.call_tool(name, arguments)

    return run
