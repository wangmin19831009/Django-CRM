from urllib.parse import urlsplit

from django.apps import AppConfig
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.http.request import validate_host


class CrmMcpConfig(AppConfig):
    name = "crm_mcp"

    def ready(self):
        if not settings.EDUPLUS_ENABLED:
            return
        if not settings.EDUPLUS_MCP_AUDIENCE:
            raise ImproperlyConfigured(
                "EDUPLUS_MCP_AUDIENCE must be set when EDUPLUS_ENABLED is true"
            )
        url = urlsplit(settings.EDUPLUS_MCP_RESOURCE)
        if (
            url.scheme not in ("http", "https")
            or not url.hostname
            or url.username is not None
            or url.path != "/mcp"
            or url.query
            or url.fragment
            or not validate_host(url.hostname, settings.ALLOWED_HOSTS)
        ):
            raise ImproperlyConfigured(
                "Set EDUPLUS_MCP_RESOURCE to the public /mcp URL on an ALLOWED_HOSTS host."
            )
