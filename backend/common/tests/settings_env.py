import os
from importlib.util import find_spec, module_from_spec
from unittest.mock import patch

PRODUCTION = {
    "ENV_TYPE": "prod",
    "SECRET_KEY": "s" * 48,
    "DOMAIN_NAME": "https://api.example.com",
    "FRONTEND_URL": "https://app.example.com",
    "AWS_BUCKET_NAME": "test-bucket",
    "EMAIL_BACKEND": "django.core.mail.backends.console.EmailBackend",
}


def load(**overrides):
    """Evaluate the actual entry point without cached settings or a local .env."""
    env = {**PRODUCTION, **overrides}
    with (
        patch.dict(
            os.environ, {k: v for k, v in env.items() if v is not None}, clear=True
        ),
        patch("dotenv.load_dotenv"),
    ):
        spec = find_spec("crm.settings")
        module = module_from_spec(spec)
        spec.loader.exec_module(module)
        return module


def production_sentry():
    with patch("sentry_sdk.init") as init:
        load(SENTRY_DSN="https://key@example.com/1")
    return init.call_args.kwargs
