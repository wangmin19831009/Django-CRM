import json
import uuid
from datetime import UTC, datetime
from unittest.mock import patch

import pytest
from cryptography.fernet import Fernet
from django.db import connection
from django.db.models.signals import post_save

from common.models import Org, Profile, User
from common.sentry_scrub import before_send
from eduplus.models import (
    EduplusClient,
    EduplusIdentity,
    EduplusTenant,
    EduplusWebhookEvent,
)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"key": "wrong"},
        {"offset": -301},
        {"offset": 301},
        {"raw": b"{"},
        {"mock": True, "key": "wrong"},
    ],
)
def test_signature_required_before_parsing(deliver, created, kwargs):
    assert deliver(created, **kwargs).status_code == 401
    assert not EduplusWebhookEvent.objects.exists()


def test_raw_bytes(deliver, created):
    assert (
        deliver(created, raw=json.dumps(created, sort_keys=True).encode()).status_code
        == 401
    )
    assert (
        deliver(
            created, raw=json.dumps(created | {"timestamp": 999}).encode()
        ).status_code
        == 401
    )
    assert not Org.objects.exists()


@pytest.mark.parametrize("field", ["token_endpoint", "jwks_uri"])
def test_reject_foreign_endpoint(deliver, created, field, integration):
    created["oauth_client"][field] = integration.EDUPLUS_ISSUER + "-other/token"
    assert deliver(created).status_code == 422
    assert not Org.objects.exists()


def test_unused_fields_sent_as_null(deliver, created):
    # EduPlus2 serializes the fields an event does not use as null.
    unused = {"credential": None, "plan": None, "hmac_credential": None, "school": None}
    assert deliver(created | unused).status_code == 200
    assert Org.objects.filter(eduplus_tenant__tenant_id=12).exists()
    assert deliver(created | {"oauth_client": None}).status_code == 422
    revoked = created | {"event": "credential.revoked", "credential": None}
    assert deliver(revoked).status_code == 422
    # A credential event carries its subscription with a null status.
    revoked = created | {
        "event": "credential.revoked",
        "event_id": str(uuid.uuid4()),
        "subscription": {"id": 25, "status": None},
        "credential": {"client_id": "north-client"},
    }
    assert deliver(revoked).status_code == 200
    suspended = created | {
        "event": "subscription.suspended",
        "event_id": str(uuid.uuid4()),
        "subscription": {"id": 25, "status": None},
    }
    assert deliver(suspended).status_code == 422


def test_bad_envelope_and_mock(deliver, created):
    assert deliver(created, event="subscription.suspended").status_code == 422
    assert deliver(created | {"app": {"id": 17}}).status_code == 422
    # The portal's test sends sample data; a signed test is acknowledged and never processed.
    for body in (created, created | {"tenant": []}, created | {"app": {"id": 1}}):
        response = deliver(body, mock=True)
        assert response.status_code == 200 and response.json() == {"mock": True}
    assert deliver(created, signed_raw=b"{", mock=True).status_code == 400
    for model in (
        Org,
        Profile,
        User,
        EduplusClient,
        EduplusTenant,
        EduplusIdentity,
        EduplusWebhookEvent,
    ):
        assert not model.objects.exists()


def test_rejection_is_logged_without_values(deliver, created, caplog, integration):
    created["tenant"]["code"] = ["secret-looking-value"]
    created["subscription"]["status"] = "echoed-status-value"  # DRF echoes a bad choice
    created["oauth_client"]["token_endpoint"] = "https://elsewhere.example/token"
    assert deliver(created).status_code == 422
    (record,) = [r for r in caplog.records if "webhook rejected" in r.getMessage()]
    message = record.getMessage()
    assert "tenant.code" in message and "subscription.status" in message
    assert "oauth_client: Unexpected issuer" in message and "elsewhere" not in message
    assert (
        "secret-looking-value" not in message and "echoed-status-value" not in message
    )
    assert created["oauth_client"]["client_secret"] not in message


def test_retry_and_redelivery(tenant, created, deliver):
    identity = EduplusIdentity.objects.get(sub="owner")
    assert identity.eduplus_user_id == "32"
    user = identity.user
    assert user.email == "eduplus-owner@users.invalid"
    assert not (user.is_staff or user.is_superuser or user.has_usable_password())
    assert tenant.org.name == "North Campus"
    assert tenant.tenant_type is None
    assert tenant.admin_bootstrapped_at
    profile = Profile.objects.get(org=tenant.org, user=user)
    assert (
        profile.role == "ADMIN" and profile.is_active and profile.is_organization_admin
    )
    assert deliver(created).json()["outcome"] == "duplicate"
    assert EduplusWebhookEvent.objects.get().outcome == "applied"
    profile.role = "USER"
    profile.is_active = False
    profile.save()
    for actor in ("owner", "other"):
        created["actor"]["user_id"] = actor
        created["event_id"] = str(uuid.uuid4())
        assert deliver(created).status_code == 200
    profile.refresh_from_db()
    assert profile.role == "USER" and not profile.is_active
    for model in (Org, User, Profile, EduplusClient, EduplusTenant, EduplusIdentity):
        assert model.objects.count() == 1


@pytest.mark.parametrize(
    "actor",
    [
        None,
        {"type": "system"},
        {"type": "user", "user_id": ""},
        {"type": "user", "user_id": "   "},
        {"type": "user"},
    ],
)
def test_incomplete_then_redelivery(deliver, created, actor):
    created["tenant"].update(tenant_type="new-type", name=None)
    assert deliver(created | {"actor": actor}).status_code == 422
    tenant = EduplusTenant.objects.get()
    assert tenant.org.name == "north" and tenant.tenant_type == "new-type"
    assert tenant.admin_bootstrapped_at is None
    assert not Profile.objects.exists() and not User.objects.exists()
    assert EduplusWebhookEvent.objects.get().outcome == "incomplete"
    assert deliver(created | {"event_id": str(uuid.uuid4())}).status_code == 200
    assert EduplusTenant.objects.get().admin_bootstrapped_at
    assert Profile.objects.get(org=tenant.org).role == "ADMIN"


def test_suspended_redelivery_completes_bootstrap(created, deliver, lifecycle):
    first = deliver(created | {"actor": {"type": "system"}})
    assert first.status_code == 422 and first.json()["outcome"] == "incomplete"
    assert not Profile.objects.exists()
    assert (
        lifecycle(
            "suspended", "suspended", 110, expires_at="2030-01-01T00:00:00Z"
        ).status_code
        == 200
    )
    tenant = EduplusTenant.objects.get()
    secret = bytes(tenant.clients.get().secret)
    redelivery = created | {"event_id": str(uuid.uuid4())}
    assert deliver(redelivery).json()["outcome"] == "applied"
    tenant.refresh_from_db()
    assert tenant.admin_bootstrapped_at
    assert Profile.objects.get(
        org=tenant.org, user__eduplusidentity__sub="owner"
    ).is_admin
    assert tenant.subscription_status == "suspended" and tenant.status_event_ts == 110
    assert tenant.expires_at is None
    assert bytes(tenant.clients.get().secret) == secret
    assert deliver(redelivery).json()["outcome"] == "duplicate"


def test_terminated_redelivery_cannot_bootstrap(created, deliver, lifecycle):
    assert deliver(created | {"actor": None}).json()["outcome"] == "incomplete"
    assert lifecycle("terminated", "terminated", 110).status_code == 200
    retry = deliver(created | {"event_id": "retry", "timestamp": 120})
    assert retry.status_code == 422 and retry.json()["outcome"] == "rejected"
    tenant = EduplusTenant.objects.get()
    assert tenant.admin_bootstrapped_at is None and not Profile.objects.exists()
    assert tenant.subscription_status == "terminated" and tenant.status_event_ts == 110


def test_rollback_and_safe_retry(created, deliver, caplog):
    secret = created["oauth_client"]["client_secret"]
    with patch("eduplus.events.create_admin", side_effect=RuntimeError(secret)):
        response = deliver(created)
    assert response.status_code == 500
    assert secret not in caplog.text + response.content.decode()
    for model in (EduplusWebhookEvent, Org, User, EduplusClient, EduplusTenant):
        assert not model.objects.exists()
    assert deliver(created).status_code == 200


def test_unknown_tenant_and_status(lifecycle):
    assert lifecycle("suspended", "suspended", 110).status_code == 404
    assert EduplusWebhookEvent.objects.get().outcome == "rejected"
    assert lifecycle("renewed", "unknown", 120).status_code == 422
    assert not Org.objects.exists()


@pytest.fixture
def credential(created, deliver):
    def post(event, timestamp, client_id="north-client", **fields):
        return deliver(
            {
                "event_id": str(uuid.uuid4()),
                "event": "credential." + event,
                "timestamp": timestamp,
                "tenant": created["tenant"],
                "app": created["app"],
                "subscription": {"id": 25},
                "credential": {"client_id": client_id, "id": 7, **fields},
            }
        )

    return post


def test_rotation_repair_revoke_and_isolation(
    created, deliver, integration, caplog, credential
):
    secret = created["oauth_client"]["client_secret"]
    responses = [deliver(created)]
    tenant = EduplusTenant.objects.get()
    other = created | {
        "tenant": {"id": 13, "code": "south"},
        "oauth_client": created["oauth_client"] | {"client_id": "south-client"},
        "event_id": str(uuid.uuid4()),
    }
    assert deliver(other).status_code == 200
    assert User.objects.count() == 1 and Profile.objects.count() == 2
    south = EduplusClient.objects.get(client_id="south-client")
    original = bytes(south.secret)

    def send(event, client_id, expected=200, **fields):
        response = credential(event, 110 + len(responses), client_id, **fields)
        assert response.status_code == expected
        responses.append(response)

    new = "temporary-rotation-test-value"
    send(
        "rotated",
        "north-client",
        new_secret=new,
        previous_secret_expires_at="2030-01-15T12:00:00",
    )
    client = tenant.clients.get()
    assert client.get_secret() == new and new.encode() not in bytes(client.secret)
    assert secret.encode() not in bytes(client.previous_secret)
    assert (
        Fernet(integration.EDUPLUS_CREDENTIAL_KEY)
        .decrypt(bytes(client.previous_secret))
        .decode()
        == secret
    )
    assert client.previous_secret_expires_at == datetime(2030, 1, 15, 12, tzinfo=UTC)
    send("repaired", "south-client", 422)
    send("revoked", "south-client", 422)
    send("created", "south-client", 422, new_secret=new)
    send(
        "rotated",
        "south-client",
        422,
        new_secret=new,
        previous_secret_expires_at="2030-01-15T12:00:00Z",
    )
    send("repaired", "repaired-client")
    client.refresh_from_db()
    assert client.status == "replaced"
    assert tenant.clients.get(status="active").get_secret() == new
    send("revoked", "repaired-client")
    assert tenant.clients.get(client_id="repaired-client").status == "revoked"
    send("created", "fresh", new_secret=new)
    assert tenant.clients.get(status="active").credential_id == 7
    south.refresh_from_db()
    assert south.status == "active" and bytes(south.secret) == original
    exposed = (
        caplog.text
        + repr(client)
        + str(client)
        + "".join(r.content.decode() for r in responses)
    )
    exposed += str(list(EduplusWebhookEvent.objects.values()))
    assert new not in exposed and secret not in exposed


@pytest.mark.parametrize("end", ["revoked", "replaced"])
def test_ended_client_returns_only_through_newer_issuance(
    tenant, credential, created, deliver, end
):
    client = tenant.clients.get()
    original = bytes(client.secret)
    if end == "revoked":
        assert credential("revoked", 130).status_code == 200
    else:
        assert credential("repaired", 130, "replacement").status_code == 200
    for ts in (120, 130):
        response = credential("created", ts, new_secret="test-value")
        assert response.status_code == 200 and response.json()["outcome"] == "stale"
    delayed = credential(
        "rotated",
        120,
        new_secret="test-value",
        previous_secret_expires_at="2030-01-01T00:00:00Z",
    )
    assert delayed.status_code == 200 and delayed.json()["outcome"] == "stale"
    client.refresh_from_db()
    assert client.status == end and bytes(client.secret) == original

    # The platform reuses the tenant-derived client id for a new subscription.
    created["subscription"].update(id=26, subscribed_at="2025-02-01T00:00:00Z")
    created["oauth_client"]["client_secret"] = "reissued-test-value"
    assert deliver(created | {"event_id": "new", "timestamp": 160}).status_code == 200
    tenant.refresh_from_db()
    client.refresh_from_db()
    assert tenant.subscription_id == 26
    assert client.status == "active" and client.event_ts == 160
    assert client.get_secret() == "reissued-test-value"
    assert tenant.clients.filter(status="active").count() == 1


@pytest.mark.parametrize("event", ["revoked", "rotated", "repaired"])
def test_newer_events_advance_revoked_client_only(tenant, credential, event):
    assert credential("revoked", 110).status_code == 200
    client = tenant.clients.get()
    original = bytes(client.secret)
    later = credential(
        event,
        150,
        id=8,
        new_secret="unused",
        previous_secret_expires_at="2030-01-01T00:00:00Z",
    )
    delayed = credential("created", 130, new_secret="delayed")
    assert later.status_code == 200 and later.json()["outcome"] == "applied"
    assert delayed.json()["outcome"] == "stale"
    client.refresh_from_db()
    assert client.status == "revoked" and client.event_ts == 150
    assert client.credential_id == 7 and bytes(client.secret) == original


@pytest.mark.parametrize("event", ["repaired", "created"])
def test_revocation_before_client_issuance(tenant, credential, event):
    revoked = credential("revoked", 150, "unknown")
    fields = {"new_secret": "delayed"} if event == "created" else {}
    delayed = credential(event, 130, "unknown", **fields)
    assert revoked.status_code == 200 and revoked.json()["outcome"] == "applied"
    assert delayed.json()["outcome"] == "stale"
    assert credential(event, 150, "unknown", **fields).json()["outcome"] == "stale"
    tombstone = tenant.clients.get(client_id="unknown")
    assert tombstone.status == "revoked" and tombstone.event_ts == 150
    assert bytes(tombstone.secret) == b""
    assert tenant.clients.get(status="active").client_id == "north-client"
    assert (
        credential("created", 160, "unknown", new_secret="issued").json()["outcome"]
        == "applied"
    )
    assert tenant.clients.get(status="active").get_secret() == "issued"


def test_rotation_ordering(tenant, credential):
    def rotate(timestamp, value):
        return credential(
            "rotated",
            timestamp,
            new_secret=value,
            previous_secret_expires_at="2030-01-01T00:00:00Z",
        ).json()["outcome"]

    assert rotate(130, "newest") == "applied"
    client = tenant.clients.get()
    previous = bytes(client.previous_secret)
    assert rotate(130, "earlier") == "stale"
    client.refresh_from_db()
    assert client.get_secret() == "newest" and bytes(client.previous_secret) == previous
    assert rotate(140, "next") == "applied"
    client.refresh_from_db()
    assert client.get_secret() == "next" and client.event_ts == 140


@pytest.mark.parametrize("timestamp", [120, 130])
def test_credentials_use_client_timestamp(tenant, credential, timestamp):
    client = tenant.clients.get()
    assert client.event_ts == 100
    assert credential("revoked", 90).json()["outcome"] == "stale"
    expiry = "2030-01-01T00:00:00Z"
    assert (
        credential(
            "rotated", 130, new_secret="latest", previous_secret_expires_at=expiry
        ).status_code
        == 200
    )
    client.refresh_from_db()
    previous = bytes(client.previous_secret)
    for event in ("created", "rotated", "repaired"):
        delayed = credential(
            event, timestamp, new_secret="older", previous_secret_expires_at=expiry
        )
        assert delayed.status_code == 200 and delayed.json()["outcome"] == "stale"
    assert credential("repaired", 125, "other").json()["outcome"] == "stale"
    assert EduplusWebhookEvent.objects.filter(outcome="stale").count() == 5
    client = tenant.clients.get()
    assert client.status == "active" and client.event_ts == 130
    assert client.get_secret() == "latest" and bytes(client.previous_secret) == previous
    # A revocation in the same second still wins; an older one does not.
    revoked = credential("revoked", timestamp).json()["outcome"]
    client.refresh_from_db()
    assert (revoked, client.status) == (
        ("applied", "revoked") if timestamp == 130 else ("stale", "active")
    )


def test_sentry_drops_payload_and_locals(created):
    event = {
        "request": {"url": "https://crm.test/api/eduplus/webhook/", "data": created},
        "exception": {
            "values": [{"stacktrace": {"frames": [{"vars": {"body": created}}]}}]
        },
    }
    assert created["oauth_client"]["client_secret"] not in str(before_send(event, {}))


@pytest.mark.postgres_only
def test_bootstrap_in_org_context(deliver, created):
    if connection.vendor != "postgresql":
        pytest.skip("Requires PostgreSQL")
    seen = []

    def observe(sender, instance, **kwargs):
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT current_setting('app.current_org', true), rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user"
            )
            seen.append(cursor.fetchone())

    post_save.connect(observe, sender=Profile)
    try:
        assert deliver(created).status_code == 200
    finally:
        post_save.disconnect(observe, sender=Profile)
    assert seen == [(str(Profile.objects.get().org_id), False, False)]
    with connection.cursor() as cursor:
        cursor.execute("SELECT current_setting('app.current_org', true)")
        assert not cursor.fetchone()[0]


def test_actor_subject_is_not_coerced_from_number(created, deliver):
    created["actor"]["user_id"] = 123
    assert deliver(created).status_code == 422
    assert not EduplusIdentity.objects.exists()


def test_replacement_refreshes_subscription_and_client(created, deliver, tenant):
    created["tenant"]["code"] = "west"
    created["subscription"].update(id=99, subscribed_at="2025-02-01T00:00:00Z")
    created["oauth_client"]["client_secret"] = "replacement-test-value"
    assert deliver(created | {"event_id": "redelivery"}).status_code == 200
    tenant.refresh_from_db()
    assert tenant.tenant_code == "west" and tenant.subscription_id == 99
    assert tenant.clients.get().get_secret() == created["oauth_client"]["client_secret"]
    assert Org.objects.get() == tenant.org


@pytest.mark.parametrize(("timestamp", "expected"), [(130, 422), (90, 200)])
def test_termination_before_replacement(
    tenant, created, deliver, lifecycle, timestamp, expected
):
    for _ in range(2):
        assert (
            lifecycle("terminated", "terminated", timestamp, id=26).status_code
            == expected
        )
    created["subscription"].update(id=26, subscribed_at="2025-02-01T00:00:00Z")
    delayed = deliver(created | {"event_id": "delayed", "timestamp": 120})
    assert delayed.status_code == 422 and delayed.json()["outcome"] == "rejected"
    tenant.refresh_from_db()
    assert tenant.ended_subscription_ids == [26]
    assert tenant.subscription_id == 25 and tenant.status_event_ts == 100
    assert tenant.clients.get().event_ts == 100


def test_historical_subscription_cannot_return(
    tenant, created, deliver, lifecycle, client
):
    assert lifecycle("terminated", "terminated", 110).status_code == 200
    replacement = created | {
        "event_id": "new",
        "timestamp": 120,
        "subscription": {
            "id": 26,
            "status": "active",
            "subscribed_at": "2025-02-01T00:00:00Z",
        },
        "oauth_client": created["oauth_client"] | {"client_secret": "new-test-value"},
    }
    assert deliver(replacement).status_code == 200
    assert lifecycle("terminated", "terminated", 130, id=26).status_code == 200
    replay = deliver(created | {"event_id": "fresh-replay", "timestamp": 140})
    assert replay.status_code == 422 and replay.json()["outcome"] == "rejected"
    stale = deliver(created | {"event_id": "old-replay"})
    assert stale.status_code == 422 and stale.json()["outcome"] == "rejected"
    tenant.refresh_from_db()
    assert tenant.ended_subscription_ids == [25, 26]
    assert tenant.subscription_id == 26 and tenant.subscription_status == "terminated"
    assert tenant.status_event_ts == 130
    assert tenant.subscribed_at == datetime(2025, 2, 1, tzinfo=UTC)
    assert tenant.clients.get().get_secret() == "new-test-value"
    assert client.get("/api/leads/", HTTP_TOKEN=tenant.org.api_key).status_code == 403


@pytest.mark.parametrize("fields", [{}, {"subscribed_at": "2025-01-14T11:30:00+01:00"}])
def test_replacement_requires_later_subscription(tenant, created, deliver, fields):
    created["subscription"] = {"id": 26, "status": "active", **fields}
    response = deliver(created | {"event_id": "new", "timestamp": 120})
    assert response.status_code == 422 and response.json()["outcome"] == "rejected"
    tenant.refresh_from_db()
    assert tenant.subscription_id == 25 and tenant.status_event_ts == 100


def test_missing_subscription_time_can_be_filled_by_redelivery(created, deliver):
    initial = created | {"subscription": {"id": 25, "status": "active"}}
    assert deliver(initial).status_code == 200
    replacement = created | {
        "event_id": "new",
        "timestamp": 120,
        "subscription": {
            "id": 26,
            "status": "active",
            "subscribed_at": "2025-02-01T00:00:00Z",
        },
    }
    assert deliver(replacement).status_code == 422
    assert deliver(created | {"event_id": "redelivery"}).status_code == 200
    assert deliver(replacement).status_code == 200
    assert EduplusTenant.objects.get().subscription_id == 26


def test_stale_subscription_cannot_supply_admin(created, deliver):
    current = created | {
        "event_id": "current",
        "timestamp": 120,
        "actor": {"type": "system"},
        "subscription": {
            "id": 26,
            "status": "active",
            "subscribed_at": "2025-02-01T00:00:00Z",
        },
    }
    assert deliver(current).json()["outcome"] == "incomplete"
    stale = deliver(created)
    assert stale.status_code == 200 and stale.json()["outcome"] == "stale"
    tenant = EduplusTenant.objects.get()
    assert tenant.subscription_id == 26 and tenant.admin_bootstrapped_at is None
    assert not Profile.objects.exists() and not EduplusIdentity.objects.exists()
    current["subscription"].update(id=27, subscribed_at="2025-03-01T00:00:00Z")
    replacement = current | {
        "event_id": "next",
        "timestamp": 130,
        "actor": {"type": "user", "user_id": "next-owner"},
    }
    assert deliver(replacement).json()["outcome"] == "applied"
    assert Profile.objects.get(
        org=tenant.org, user__eduplusidentity__sub="next-owner"
    ).is_admin


@pytest.mark.parametrize("status", ["suspended", "expired", "terminated"])
def test_newer_created_redelivery_does_not_restore_known_subscription(
    tenant, created, deliver, lifecycle, status
):
    assert lifecycle(status, status, 110).status_code == 200
    secret = bytes(tenant.clients.get().secret)
    redelivery = created | {"event_id": str(uuid.uuid4()), "timestamp": 200}
    redelivery["oauth_client"] = created["oauth_client"] | {
        "client_secret": "replacement-test-value"
    }
    expected = "rejected" if status == "terminated" else "applied"
    assert deliver(redelivery).json()["outcome"] == expected
    tenant.refresh_from_db()
    assert tenant.subscription_status == status and tenant.status_event_ts == 110
    assert bytes(tenant.clients.get().secret) == secret


@pytest.mark.parametrize("first", ["rotated", "created"])
def test_same_second_revocation_wins_in_either_order(tenant, credential, first):
    fields = {"new_secret": "test-value"}
    if first == "rotated":
        fields["previous_secret_expires_at"] = "2030-01-01T00:00:00Z"
    assert _outcome(credential(first, 130, **fields)) == "applied"
    assert credential("revoked", 130).json()["outcome"] == "applied"
    assert tenant.clients.get().status == "revoked"

    assert _outcome(credential("created", 140, new_secret="test-value")) == "applied"
    assert credential("revoked", 150).json()["outcome"] == "applied"
    for event in ("created", "rotated", "repaired"):
        late = credential(
            event,
            150,
            new_secret="test-value",
            previous_secret_expires_at="2030-01-01T00:00:00Z",
        )
        assert late.json()["outcome"] == "stale"
    assert tenant.clients.get().status == "revoked"


def _outcome(response):
    return response.json()["outcome"]


@pytest.mark.parametrize("reactivate_first", [False, True])
def test_same_second_suspension_wins(tenant, lifecycle, reactivate_first):
    assert _outcome(lifecycle("suspended", "suspended", 110)) == "applied"
    if reactivate_first:
        assert _outcome(lifecycle("reactivated", "active", 120)) == "applied"
        assert _outcome(lifecycle("suspended", "suspended", 120)) == "applied"
    else:
        assert _outcome(lifecycle("suspended", "suspended", 120)) == "applied"
        assert _outcome(lifecycle("reactivated", "active", 120)) == "stale"
    tenant.refresh_from_db()
    assert tenant.subscription_status == "suspended"


@pytest.mark.parametrize("renew_first", [False, True])
def test_same_second_expiry_wins(tenant, lifecycle, renew_first):
    renew = {"expires_at": "2031-01-01T00:00:00Z"}
    assert _outcome(lifecycle("expired", "expired", 110)) == "applied"
    if renew_first:
        assert _outcome(lifecycle("renewed", "active", 120, **renew)) == "applied"
        assert _outcome(lifecycle("expired", "expired", 120)) == "applied"
    else:
        assert _outcome(lifecycle("expired", "expired", 120)) == "applied"
        assert _outcome(lifecycle("renewed", "active", 120, **renew)) == "stale"
    tenant.refresh_from_db()
    assert tenant.subscription_status == "expired"


def test_rejected_suspension_still_blocks_same_second_renewal(tenant, lifecycle):
    assert _outcome(lifecycle("expired", "expired", 110)) == "applied"
    assert _outcome(lifecycle("suspended", "suspended", 120)) == "rejected"
    renew = {"expires_at": "2031-01-01T00:00:00Z"}
    assert _outcome(lifecycle("renewed", "active", 120, **renew)) == "stale"
    tenant.refresh_from_db()
    assert tenant.subscription_status == "expired"


@pytest.mark.parametrize("terminate_first", [False, True])
def test_same_second_replacement_and_old_termination(
    tenant, lifecycle, created, deliver, terminate_first
):
    created["subscription"].update(id=26, subscribed_at="2025-02-01T00:00:00Z")
    replacement = created | {"event_id": str(uuid.uuid4()), "timestamp": 130}
    if terminate_first:
        assert _outcome(lifecycle("terminated", "terminated", 130)) == "applied"
        assert _outcome(deliver(replacement)) == "applied"
    else:
        assert _outcome(deliver(replacement)) == "applied"
        assert _outcome(lifecycle("terminated", "terminated", 130)) == "rejected"
    tenant.refresh_from_db()
    assert (tenant.subscription_id, tenant.subscription_status) == (26, "active")
    assert 25 in tenant.ended_subscription_ids


def test_same_second_restore_of_other_subscription_is_rejected(
    tenant, lifecycle, deliver, created
):
    assert _outcome(lifecycle("suspended", "suspended", 110)) == "applied"
    other = deliver(
        {
            "event": "subscription.reactivated",
            "event_id": str(uuid.uuid4()),
            "timestamp": 110,
            "tenant": created["tenant"],
            "app": created["app"],
            "subscription": {"id": 99, "status": "active"},
        }
    )
    assert other.status_code == 422 and _outcome(other) == "rejected"


def test_same_second_redelivery_backfills_subscription_time(
    created, deliver, lifecycle
):
    initial = created | {"subscription": {"id": 25, "status": "active"}}
    assert _outcome(deliver(initial)) == "applied"
    assert _outcome(lifecycle("suspended", "suspended", 100)) == "applied"
    redelivery = created | {"event_id": str(uuid.uuid4())}
    redelivery["subscription"] = {
        "id": 25,
        "status": "active",
        "subscribed_at": "2025-01-01T00:00:00Z",
    }
    assert _outcome(deliver(redelivery)) == "applied"
    tenant = EduplusTenant.objects.get()
    assert tenant.subscribed_at == datetime(2025, 1, 1, tzinfo=UTC)
    assert tenant.subscription_status == "suspended"
    later = created | {"event_id": str(uuid.uuid4()), "timestamp": 140}
    later["subscription"] = {
        "id": 26,
        "status": "active",
        "subscribed_at": "2025-02-01T00:00:00Z",
    }
    assert _outcome(deliver(later)) == "applied"


@pytest.mark.parametrize(
    "steps",
    [
        [("expired", "expired", 110), ("suspended", "suspended", 120)],
        [("suspended", "suspended", 110), ("suspended", "suspended", 120)],
    ],
)
@pytest.mark.parametrize("restore", [("renewed", "active"), ("reactivated", "active")])
def test_late_termination_is_final(tenant, lifecycle, steps, restore):
    for event, status, ts in steps:
        lifecycle(event, status, ts)
    assert _outcome(lifecycle("terminated", "terminated", 115)) == "applied"
    later = lifecycle(*restore, 130, expires_at="2031-01-01T00:00:00Z")
    assert _outcome(later) == "rejected"
    tenant.refresh_from_db()
    assert tenant.subscription_status == "terminated"
    assert 25 in tenant.ended_subscription_ids
