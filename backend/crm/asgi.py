"""One ASGI entry point for Django and the EduPlus MCP resource server."""

import os

from asgiref.sync import ThreadSensitiveContext, sync_to_async
from django.conf import settings
from django.core.asgi import get_asgi_application
from django.db import close_old_connections
from starlette.routing import Router

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "crm.settings")


def build_application():
    django = get_asgi_application()
    if not settings.EDUPLUS_ENABLED:
        return Router(default=django, redirect_slashes=False)

    from crm_mcp.server import build_server

    mcp = build_server()
    paths = {route.path for route in mcp.routes}

    async def dispatch(scope, receive, send):
        if scope["type"] == "lifespan":
            # The SDK app's own lifespan runs the session manager.
            await mcp(scope, receive, send)
        elif scope["type"] == "http" and scope["path"] in paths:
            async with ThreadSensitiveContext():
                try:
                    await mcp(scope, receive, send)
                finally:
                    # Verification and audit also use the ORM outside Django requests.
                    await sync_to_async(close_old_connections)()
        else:
            await django(scope, receive, send)

    return dispatch


application = build_application()
