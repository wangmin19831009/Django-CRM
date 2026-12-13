import hashlib
import hmac
import json
import secrets
import time
import uuid

import pytest
from cryptography.fernet import Fernet
from django.test import Client

from eduplus.models import EduplusTenant


@pytest.fixture(autouse=True)
def integration(settings):
    settings.EDUPLUS_ENABLED = True
    settings.EDUPLUS_APP_ID = 42
    settings.EDUPLUS_ISSUER = "https://id.test/realms/crm"
    settings.EDUPLUS_WEBHOOK_SECRET = secrets.token_urlsafe()
    settings.EDUPLUS_CREDENTIAL_KEY = Fernet.generate_key().decode()
    settings.EDUPLUS_OIDC_REDIRECT_URI = "https://crm.test/callback"
    return settings


@pytest.fixture
def created(integration):
    endpoint = integration.EDUPLUS_ISSUER + "/protocol/openid-connect/"
    return {
        "event": "subscription.created",
        "event_id": str(uuid.uuid4()),
        "timestamp": 100,
        "app": {"id": 42},
        "tenant": {
            "id": 12,
            "code": "north",
            "name": "North Campus",
            "tenant_type": None,
        },
        "subscription": {
            "id": 25,
            "status": "active",
            "subscribed_at": "2025-01-14T10:30:00Z",
        },
        "actor": {"type": "user", "user_id": "owner", "eduplus_user_id": "32"},
        "oauth_client": {
            "client_id": "north-client",
            "client_secret": secrets.token_urlsafe(),
            "token_endpoint": endpoint + "token",
            "jwks_uri": endpoint + "certs",
        },
    }


@pytest.fixture
def deliver(integration):
    client = Client(enforce_csrf_checks=True)

    def post(
        payload,
        *,
        key=None,
        event=None,
        offset=0,
        raw=None,
        signed_raw=None,
        mock=False,
    ):
        body = signed_raw if signed_raw is not None else json.dumps(payload).encode()
        ts = int(time.time()) + offset
        event = event or payload["event"]
        signature = hmac.new(
            (key or integration.EDUPLUS_WEBHOOK_SECRET).encode(),
            f"{ts}.{event}.".encode() + body,
            hashlib.sha256,
        ).hexdigest()
        return client.post(
            "/api/eduplus/webhook/",
            raw if raw is not None else body,
            content_type="application/json",
            HTTP_X_EDUPLUS_TIMESTAMP=str(ts),
            HTTP_X_EDUPLUS_SIGNATURE="sha256=" + signature,
            HTTP_X_EDUPLUS_EVENT=event,
            HTTP_X_EDUPLUS_MOCK=str(mock).lower(),
            HTTP_AUTHORIZATION="Bearer invalid",
        )

    return post


@pytest.fixture
def tenant(created, deliver):
    assert deliver(created).status_code == 200
    return EduplusTenant.objects.select_related("org").get()


@pytest.fixture
def lifecycle(created, deliver):
    def post(event, status, timestamp, **fields):
        return deliver(
            {
                "event": f"subscription.{event}",
                "event_id": str(uuid.uuid4()),
                "timestamp": timestamp,
                "tenant": created["tenant"],
                "app": created["app"],
                "subscription": {"id": 25, "status": status, **fields},
            }
        )

    return post
