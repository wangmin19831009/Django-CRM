from cryptography.fernet import Fernet
from django.apps import AppConfig
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

PUBLIC_PATHS = (
    "/api/eduplus/webhook/",
    "/api/auth/eduplus/start/",
    "/api/auth/eduplus/callback/",
)


class EduplusConfig(AppConfig):
    name = "eduplus"

    def ready(self):
        from common.middleware.rls_context import RequireOrgContext

        for path in PUBLIC_PATHS:
            if path not in RequireOrgContext.EXEMPT_EXACT_PATHS:
                RequireOrgContext.EXEMPT_EXACT_PATHS.append(path)

        if settings.EDUPLUS_ENABLED:
            for name in (
                "EDUPLUS_ISSUER",
                "EDUPLUS_APP_ID",
                "EDUPLUS_WEBHOOK_SECRET",
                "EDUPLUS_CREDENTIAL_KEY",
                "EDUPLUS_OIDC_REDIRECT_URI",
            ):
                if not getattr(settings, name):
                    raise ImproperlyConfigured(
                        f"{name} must be set when EDUPLUS_ENABLED is true"
                    )
            try:
                Fernet(settings.EDUPLUS_CREDENTIAL_KEY)
            except ValueError:
                raise ImproperlyConfigured(
                    "EDUPLUS_CREDENTIAL_KEY must be a Fernet key"
                ) from None
