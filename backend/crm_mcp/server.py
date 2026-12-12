from urllib.parse import urlsplit

from asgiref.sync import sync_to_async
from django.conf import settings
from mcp import types
from mcp.server import Server
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.settings import AuthSettings
from mcp.server.transport_security import TransportSecuritySettings

from crm_mcp.auth import EduplusVerifier, Principal
from crm_mcp.tools import TOOLS, execute


async def list_tools(ctx, params):
    return types.ListToolsResult(tools=[tool.schema for tool in TOOLS.values()])


async def call_tool(ctx, params):
    principal = get_access_token()
    if not isinstance(principal, Principal):
        raise PermissionError
    return await sync_to_async(execute, thread_sensitive=True)(
        principal.profile, params.name, params.arguments or {}
    )


def build_server():
    server = Server(
        "BottleCRM",
        on_list_tools=list_tools,
        on_call_tool=call_tool,
    )
    auth = AuthSettings(
        issuer_url=settings.EDUPLUS_ISSUER,
        resource_server_url=settings.EDUPLUS_MCP_RESOURCE,
        validate_token_resource=False,  # EduplusVerifier checks the mapped audience.
    )
    # The SDK understands wildcard ports, not Django's domain wildcards. Include
    # the concrete public host checked against ALLOWED_HOSTS at startup.
    hosts = {urlsplit(settings.EDUPLUS_MCP_RESOURCE).hostname}
    hosts.update(
        h for h in settings.ALLOWED_HOSTS if h != "*" and not h.startswith(".")
    )
    allowed = [value for h in sorted(hosts) for value in (h, f"{h}:*")]
    return server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        token_verifier=EduplusVerifier(),
        auth=auth,
        transport_security=TransportSecuritySettings(
            allowed_hosts=allowed,
            allowed_origins=[
                f"{scheme}://{h}" for h in allowed for scheme in ("http", "https")
            ],
        ),
    )
