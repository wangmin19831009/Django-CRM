from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from django.apps import apps
from django.core.exceptions import ImproperlyConfigured
from django.utils import timezone

from automation.tasks import send_member_email
from cases.tasks import scan_for_breached_cases
from common.app_members import create_app_member
from common.models import Org, PersonalAccessToken, Profile
from common.serializer import OrgAwareRefreshToken
from eduplus.models import EduplusTenant, EduplusWebhookEvent

REFRESH = "/api/auth/refresh-token/"
SWITCH = "/api/auth/switch-org/"


def test_lifecycle_all_credentials(client, tenant, lifecycle, created, deliver):
    profile = Profile.objects.get()
    org = tenant.org
    token = OrgAwareRefreshToken.for_user_and_org(profile.user, org, profile)
    jwt_header = {"HTTP_AUTHORIZATION": f"Bearer {token.access_token}"}
    pat, _ = PersonalAccessToken.generate(profile=profile, name="person")
    app = create_app_member(org, "Sync")
    app_pat, _ = PersonalAccessToken.generate(profile=app, name="app")
    headers = [
        jwt_header,
        {"HTTP_TOKEN": org.api_key},
        {"HTTP_TOKEN": pat},
        {"HTTP_AUTHORIZATION": f"Bearer {app_pat}"},
    ]

    def check_access(expected):
        for header in headers:
            response = client.get("/api/leads/", **header)
            assert response.status_code == expected
            if expected == 403:
                assert response.json() == {
                    "detail": "This organization needs an active EduPlus subscription.",
                    "code": "subscription_inactive",
                }

    check_access(200)
    assert lifecycle("suspended", "suspended", 110).status_code == 200
    assert deliver(created | {"event_id": "late-created"}).json()["outcome"] == "stale"
    check_access(403)
    assert client.post(REFRESH, {"refresh": str(token)}).status_code == 403
    assert client.post(SWITCH, {"org_id": str(org.pk)}, **jwt_header).status_code == 403

    profile.role = "USER"
    profile.save()
    assert lifecycle("reactivated", "active", 120).status_code == 200
    assert lifecycle("suspended", "suspended", 115).json()["outcome"] == "stale"
    assert EduplusWebhookEvent.objects.filter(outcome="stale").count() == 2
    profile.refresh_from_db()
    assert profile.role == "USER"
    assert client.get("/api/leads/", **jwt_header).status_code == 200
    assert client.post(REFRESH, {"refresh": str(token)}).status_code == 200
    assert client.post(SWITCH, {"org_id": str(org.pk)}, **jwt_header).status_code == 200
    profile.role = "ADMIN"
    profile.save()
    check_access(200)
    assert lifecycle("terminated", "terminated", 130).status_code == 200
    check_access(403)
    assert Profile.objects.filter(pk=profile.pk, org=org, is_active=True).exists()
    assert Org.objects.filter(pk=org.pk, is_active=True).exists()


@pytest.mark.parametrize(
    ("status", "event"),
    [
        ("terminated", "reactivated"),
        ("terminated", "renewed"),
        ("expired", "reactivated"),
        ("suspended", "renewed"),
        ("active", "reactivated"),
    ],
)
def test_invalid_restoration(client, tenant, lifecycle, status, event):
    if status != "active":
        assert lifecycle(status, status, 110).status_code == 200
    fields = {"expires_at": "2099-01-01T00:00:00Z"} if event == "renewed" else {}
    response = lifecycle(event, "active", 120, **fields)
    assert response.status_code == 422 and response.json()["outcome"] == "rejected"
    tenant.refresh_from_db()
    assert tenant.subscription_status == status
    assert tenant.status_event_ts == (100 if status == "active" else 110)
    expected = 200 if status == "active" else 403
    assert (
        client.get("/api/leads/", HTTP_TOKEN=tenant.org.api_key).status_code == expected
    )


@pytest.mark.parametrize(
    "reason", ["user_unsubscribed", "admin_revoked", "admin_disabled", "expired"]
)
@pytest.mark.parametrize("event", ["renewed", "reactivated"])
def test_termination_is_terminal(client, tenant, lifecycle, reason, event):
    assert (
        lifecycle("terminated", "terminated", 110, status_reason=reason).status_code
        == 200
    )
    response = lifecycle(event, "active", 120, expires_at="2099-01-01T00:00:00Z")
    assert response.status_code == 422 and response.json()["outcome"] == "rejected"
    tenant.refresh_from_db()
    assert tenant.subscription_status == "terminated" and tenant.status_reason == reason
    assert tenant.status_event_ts == 110
    assert client.get("/api/leads/", HTTP_TOKEN=tenant.org.api_key).status_code == 403


@pytest.mark.parametrize(
    ("event", "status", "expected"),
    [("expired", "terminated", "expired"), ("terminated", "expired", "terminated")],
)
def test_expiry_normalization_follows_event(tenant, lifecycle, event, status, expected):
    assert lifecycle(event, status, 110, status_reason="expired").status_code == 200
    tenant.refresh_from_db()
    assert tenant.subscription_status == expected


def test_termination_requires_new_subscription(
    client, tenant, lifecycle, created, deliver
):
    profile = Profile.objects.get()
    profile.role = "USER"
    profile.save()
    token = OrgAwareRefreshToken.for_user_and_org(profile.user, tenant.org, profile)
    header = {"HTTP_AUTHORIZATION": f"Bearer {token.access_token}"}
    assert lifecycle("terminated", "terminated", 110).status_code == 200
    assert client.get("/api/leads/", **header).status_code == 403

    assert deliver(created | {"event_id": "old", "timestamp": 120}).status_code == 422
    tenant.refresh_from_db()
    assert tenant.subscription_status == "terminated"
    assert client.get("/api/leads/", **header).status_code == 403

    created["subscription"].update(id=26, subscribed_at="2025-02-01T00:00:00Z")
    assert deliver(created | {"event_id": "new", "timestamp": 130}).status_code == 200
    tenant.refresh_from_db()
    assert tenant.subscription_id == 26
    assert Org.objects.get() == tenant.org
    assert Profile.objects.get() == profile
    profile.refresh_from_db()
    assert profile.role == "USER"
    assert client.get("/api/leads/", **header).status_code == 200


def test_status_event_checks_timestamp_before_subscription_id(tenant, lifecycle):
    stale = lifecycle("suspended", "suspended", 90, id=26)
    assert stale.status_code == 200 and stale.json()["outcome"] == "stale"
    for timestamp in (100, 110):
        wrong = lifecycle("suspended", "suspended", timestamp, id=26)
        assert wrong.status_code == 422 and wrong.json()["outcome"] == "rejected"
    tenant.refresh_from_db()
    assert tenant.subscription_id == 25 and tenant.subscription_status == "active"
    assert tenant.status_event_ts == 100


@pytest.mark.parametrize("enabled", [True, False])
def test_inactive_org(integration, tenant, client, enabled):
    integration.EDUPLUS_ENABLED = enabled
    profile = Profile.objects.get()
    token = OrgAwareRefreshToken.for_user_and_org(profile.user, tenant.org, profile)
    header = {"HTTP_AUTHORIZATION": f"Bearer {token.access_token}"}
    tenant.org.is_active = False
    tenant.org.save()
    response = client.get("/api/org/modules/", **header, HTTP_ACCEPT_LANGUAGE="ja")
    assert response.status_code == 403
    assert response.json() == {
        "detail": "この組織は無効です。",
        "code": "org_inactive",
    }
    assert client.post(REFRESH, {"refresh": str(token)}).status_code == 403
    assert (
        client.post(SWITCH, {"org_id": str(tenant.org_id)}, **header).status_code == 403
    )


def test_expiry_cannot_be_bypassed_by_suspension(client, tenant, lifecycle):
    assert lifecycle("expired", "expired", 110).status_code == 200
    suspend = lifecycle("suspended", "suspended", 120)
    reactivate = lifecycle("reactivated", "active", 130)
    assert suspend.status_code == reactivate.status_code == 422
    tenant.refresh_from_db()
    assert tenant.subscription_status == "expired" and tenant.status_event_ts == 120
    assert client.get("/api/leads/", HTTP_TOKEN=tenant.org.api_key).status_code == 403


def test_suspension_cannot_clear_past_expiry(client, created, deliver, lifecycle):
    created["subscription"]["expires_at"] = "2025-02-01T00:00:00Z"
    assert deliver(created).status_code == 200
    assert lifecycle("suspended", "suspended", 110, expires_at=None).status_code == 200
    assert lifecycle("reactivated", "active", 120).status_code == 200
    tenant = EduplusTenant.objects.get()
    assert tenant.expires_at == datetime(2025, 2, 1, tzinfo=UTC)
    assert client.get("/api/leads/", HTTP_TOKEN=tenant.org.api_key).status_code == 403


@pytest.mark.parametrize(
    "fields", [{}, {"expires_at": None}, {"expires_at": "2099-01-01T00:00:00Z"}]
)
def test_reactivation_keeps_expiry(created, deliver, lifecycle, fields):
    created["subscription"]["expires_at"] = "2030-01-01T00:00:00Z"
    assert deliver(created).status_code == 200
    assert lifecycle("suspended", "suspended", 110).status_code == 200
    assert lifecycle("reactivated", "active", 120, **fields).status_code == 200
    tenant = EduplusTenant.objects.get()
    assert tenant.subscription_status == "active"
    assert tenant.expires_at == datetime(2030, 1, 1, tzinfo=UTC)


@pytest.mark.parametrize("fields", [{}, {"expires_at": None}])
def test_renewal_requires_expiry(tenant, lifecycle, fields):
    assert lifecycle("expired", "expired", 110).status_code == 200
    assert lifecycle("renewed", "active", 120, **fields).status_code == 422
    assert not EduplusWebhookEvent.objects.filter(event="subscription.renewed").exists()
    tenant.refresh_from_db()
    assert tenant.subscription_status == "expired" and tenant.status_event_ts == 110


@pytest.mark.parametrize("expiry", ["2030-01-01T00:00:00Z", "2029-01-01T00:00:00Z"])
def test_renewal_must_extend_expiry(created, deliver, lifecycle, expiry):
    created["subscription"]["expires_at"] = "2030-01-01T00:00:00Z"
    assert deliver(created).status_code == 200
    assert lifecycle("expired", "expired", 110).status_code == 200
    renewal = lifecycle("renewed", "active", 120, expires_at=expiry)
    assert renewal.status_code == 422 and renewal.json()["outcome"] == "rejected"
    tenant = EduplusTenant.objects.get()
    assert tenant.subscription_status == "expired" and tenant.status_event_ts == 110
    assert tenant.expires_at == datetime(2030, 1, 1, tzinfo=UTC)


def test_expiry_notices_and_queued_work(tenant, lifecycle, client):
    profile = Profile.objects.get()
    token = OrgAwareRefreshToken.for_user_and_org(profile.user, tenant.org, profile)
    headers = {"HTTP_AUTHORIZATION": f"Bearer {token.access_token}"}
    past = timezone.now() - timedelta(days=1)
    future = timezone.now() + timedelta(days=1)
    assert (
        lifecycle("renewed", "active", 101, expires_at=past.isoformat()).status_code
        == 200
    )
    for event in ("expiring", "plan_changed"):
        assert (
            lifecycle(event, "active", 120, expires_at=future.isoformat()).status_code
            == 200
        )
    assert client.get("/api/leads/", **headers).status_code == 403
    with (
        patch("cases.tasks._scan_org", return_value=1) as scan,
        patch("automation.tasks.active_people") as people,
    ):
        assert scan_for_breached_cases() == 0
        scan.assert_not_called()
        send_member_email([], "test", "test", "/", tenant.org_id)
        people.assert_not_called()
        assert (
            lifecycle(
                "renewed", "active", 110, expires_at=future.isoformat()
            ).status_code
            == 200
        )
        assert scan_for_breached_cases() == 1
        send_member_email([], "test", "test", "/", tenant.org_id)
        people.assert_called_once()
    assert client.get("/api/leads/", **headers).status_code == 200
    assert lifecycle("expired", "expired", 111).status_code == 200
    tenant.refresh_from_db()
    assert tenant.subscription_status == "expired"
    assert client.get("/api/leads/", **headers).status_code == 403
    assert (
        lifecycle(
            "renewed",
            "active",
            113,
            expires_at=(future + timedelta(days=1)).isoformat(),
        ).status_code
        == 200
    )
    assert client.get("/api/leads/", **headers).status_code == 200


@pytest.mark.parametrize(
    ("endpoint", "normal"),
    [
        ("google/", 400),
        ("google/callback/", 400),
        ("magic-link/request/", 200),
        ("magic-link/verify/", 400),
        ("magic-link/verify-code/", 400),
    ],
)
def test_native_login(client, integration, endpoint, normal):
    path = "/api/auth/" + endpoint
    response = client.post(path, {})
    assert response.status_code == 403 and "EduPlus" in response.json()["detail"]
    integration.EDUPLUS_ENABLED = False
    assert client.post(path, {}).status_code == normal


def test_native_signup_and_disabled_routes(
    client, integration, admin_user, deliver, created
):
    token = OrgAwareRefreshToken.for_user_and_org(admin_user, None)
    header = {"HTTP_AUTHORIZATION": f"Bearer {token.access_token}"}
    assert client.post("/api/org/", {"name": "North"}, **header).status_code == 403
    integration.EDUPLUS_ENABLED = False
    assert deliver(created).status_code == 404
    for endpoint in ("start", "callback"):
        assert client.post(f"/api/auth/eduplus/{endpoint}/").status_code == 404
    assert client.post("/api/org/", {"name": "North"}, **header).status_code == 201
    assert Profile.objects.get(user=admin_user).role == "ADMIN"


@pytest.mark.parametrize(
    "name",
    [
        "EDUPLUS_APP_ID",
        "EDUPLUS_ISSUER",
        "EDUPLUS_CREDENTIAL_KEY",
        "EDUPLUS_WEBHOOK_SECRET",
        "EDUPLUS_OIDC_REDIRECT_URI",
    ],
)
def test_required_settings(integration, name):
    setattr(integration, name, None)
    with pytest.raises(ImproperlyConfigured, match=name):
        apps.get_app_config("eduplus").ready()


def test_unmapped_org_requires_subscription_only_in_eduplus_mode(
    admin_client, integration
):
    assert admin_client.get("/api/leads/").status_code == 403
    integration.EDUPLUS_ENABLED = False
    assert admin_client.get("/api/leads/").status_code == 200
