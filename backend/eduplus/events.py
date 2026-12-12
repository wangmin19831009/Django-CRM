from django.db import transaction
from django.utils import timezone

from common.models import User
from common.provisioning import create_admin, create_org
from eduplus.models import (
    EduplusClient,
    EduplusIdentity,
    EduplusTenant,
    EduplusWebhookEvent,
)
from eduplus.payloads import CREDENTIAL_EVENTS, NOTICES


class Rejected(Exception):
    pass


# Replacements are ordered by subscribed_at instead, and terminations by subscription id.
RESTORING_EVENTS = ("subscription.reactivated", "subscription.renewed")
RESTRICTING_EVENTS = (
    "subscription.suspended",
    "subscription.expired",
    "subscription.terminated",
)


class Stale(Exception):
    pass


def _client_for_tenant(tenant, client_id):
    client = EduplusClient.objects.filter(client_id=client_id).first()
    if client and client.tenant_id != tenant.pk:
        raise Rejected("Client does not belong to tenant")
    return client or EduplusClient(tenant=tenant, client_id=client_id)


def _store_client(tenant, client, secret, timestamp, credential_id=None):
    active = tenant.clients.filter(status="active")
    if active.filter(event_ts__gt=timestamp).exists() or (
        client.status != "active" and client.event_ts >= timestamp
    ):
        raise Stale
    # Client ids are derived from the tenant code, so a newer issuance may revive one.
    active.exclude(client_id=client.client_id).update(
        status="replaced", event_ts=timestamp
    )
    client.status = "active"
    client.event_ts = timestamp
    if credential_id is not None:
        client.credential_id = credential_id
    client.set_secret(secret)
    client.save()
    return client


def _credential(tenant, event, credential, timestamp):
    client_id = credential["client_id"]
    secret = credential.get("new_secret")
    credential_id = credential.get("id")
    target = _client_for_tenant(tenant, client_id)
    current = target if target.pk else None
    if not current and event == "credential.repaired":
        current = tenant.clients.filter(status="active").first()
    # Same-second order is unknowable, so only a revocation wins a tie.
    if current and (
        timestamp < current.event_ts
        or (timestamp == current.event_ts and event != "credential.revoked")
    ):
        raise Stale
    if event == "credential.created":
        _store_client(tenant, target, secret, timestamp, credential_id)
        return
    if not current and event == "credential.revoked":
        target.status = "revoked"
        target.secret = b""
        target.event_ts = timestamp
        target.save()
        return
    if not current:
        raise Rejected("No active client")
    if current.status != "active":
        current.event_ts = timestamp
        current.save(update_fields=["event_ts"])
        return
    if event == "credential.repaired":
        if current.client_id != client_id:
            replacement = _store_client(
                tenant,
                target,
                secret or current.get_secret(),
                timestamp,
                credential_id or current.credential_id,
            )
            if not secret and current.previous_secret:
                replacement.previous_secret = current.previous_secret
                replacement.previous_secret_expires_at = (
                    current.previous_secret_expires_at
                )
                replacement.save()
            return
        if secret:
            current.set_secret(secret)
    elif event == "credential.rotated":
        current.previous_secret = current.secret
        current.previous_secret_expires_at = credential["previous_secret_expires_at"]
        current.set_secret(secret)
    elif event == "credential.revoked":
        current.status = "revoked"

    if credential_id is not None:
        current.credential_id = credential_id
    current.event_ts = timestamp
    current.save()


def _bootstrap(tenant, actor):
    sub = actor["user_id"]
    identity, _ = EduplusIdentity.objects.get_or_create(
        sub=sub,
        defaults={
            "user": lambda: User.objects.create_user(
                email=EduplusIdentity.placeholder(sub)
            ),
            "eduplus_user_id": actor.get("eduplus_user_id"),
        },
    )
    create_admin(tenant.org, identity.user)
    tenant.admin_bootstrapped_at = timezone.now()
    tenant.save(update_fields=["admin_bootstrapped_at", "updated_at"])


def _update_subscription(tenant, payload):
    event = payload["event"]
    sub = payload["subscription"]
    current = tenant.subscription_status
    same_subscription = sub["id"] == tenant.subscription_id
    if same_subscription and current == "terminated" and sub["status"] != "terminated":
        raise Rejected("Subscription has ended")
    if event == "subscription.created":
        subscribed_at = sub.get("subscribed_at")
        if not same_subscription and (
            subscribed_at is None
            or tenant.subscribed_at is None
            or subscribed_at <= tenant.subscribed_at
        ):
            raise Rejected("Replacement subscription must be newer")
        tenant.subscribed_at = subscribed_at
        tenant.expires_at = sub.get("expires_at")
        tenant.tenant_code = payload["tenant"]["code"]
        tenant.tenant_type = payload["tenant"].get("tenant_type")
        client = payload["oauth_client"]
        _store_client(
            tenant,
            _client_for_tenant(tenant, client["client_id"]),
            client["client_secret"],
            payload["timestamp"],
        )
    else:
        if event == "subscription.suspended" and current not in ("active", "suspended"):
            raise Rejected("Only active subscriptions can be suspended")
        if event == "subscription.reactivated" and current != "suspended":
            raise Rejected("Only suspended subscriptions can be reactivated")
        if event == "subscription.renewed":
            if current not in ("active", "expired"):
                raise Rejected("Only active or expired subscriptions can be renewed")
            if tenant.expires_at is not None and sub["expires_at"] <= tenant.expires_at:
                raise Rejected("Renewal must extend the subscription")
            tenant.expires_at = sub["expires_at"]

    tenant.subscription_id = sub["id"]
    tenant.subscription_status = sub["status"]
    tenant.status_reason = sub.get("status_reason")
    tenant.status_event_ts = payload["timestamp"]
    tenant.save()


def _apply(payload):
    event = payload["event"]
    info = payload["tenant"]
    timestamp = payload["timestamp"]
    app_id = payload["app"]["id"]
    tenants = EduplusTenant.objects.select_for_update()
    if event == "subscription.created":
        name = (info.get("name") or "").strip() or info["code"]
        # Callable runs inside get_or_create's savepoint, so a racing insert cannot orphan an org.
        tenant, fresh = tenants.get_or_create(
            tenant_id=info["id"],
            defaults={
                "org": lambda: create_org(name=name[:100])[0],
                "app_id": app_id,
                "tenant_code": info["code"],
                "subscription_id": payload["subscription"]["id"],
                "subscription_status": payload["subscription"]["status"],
                "status_event_ts": timestamp,
            },
        )
    else:
        tenant, fresh = tenants.filter(tenant_id=info["id"]).first(), False
    if not tenant or tenant.app_id != app_id:
        return "rejected", "Unknown tenant", 404

    if event in CREDENTIAL_EVENTS:
        _credential(tenant, event, payload["credential"], timestamp)
    elif event not in NOTICES:
        subscription_id = payload["subscription"]["id"]
        if (
            event == "subscription.created"
            and subscription_id in tenant.ended_subscription_ids
        ):
            raise Rejected("Subscription has ended")
        if (
            event == "subscription.terminated"
            and subscription_id not in tenant.ended_subscription_ids
        ):
            tenant.ended_subscription_ids.append(subscription_id)
            tenant.save(update_fields=["ended_subscription_ids"])

        # Redelivery may carry a new timestamp and an "active" status, so a known
        # subscription's status changes only through lifecycle events.
        redelivered = (
            event == "subscription.created"
            and not fresh
            and subscription_id == tenant.subscription_id
        )
        # Termination is final, so a late one for the current subscription still ends it.
        if (
            event == "subscription.terminated"
            and subscription_id == tenant.subscription_id
            and timestamp < tenant.status_event_ts
            and tenant.subscription_status != "terminated"
        ):
            tenant.subscription_status = "terminated"
            tenant.status_reason = payload["subscription"].get("status_reason")
            tenant.save(
                update_fields=["subscription_status", "status_reason", "updated_at"]
            )
            return "applied", "", 200
        # A same-second event may restrict access but never restore it.
        tied_restore = (
            not fresh
            and timestamp == tenant.status_event_ts
            and event in RESTORING_EVENTS
            and subscription_id == tenant.subscription_id
            and tenant.subscription_status != "active"
        )
        # Return rather than roll back a termination recorded for a stale or mismatched event.
        if timestamp < tenant.status_event_ts or tied_restore:
            if not redelivered or tenant.admin_bootstrapped_at is not None:
                return "stale", "", 200
        elif (
            event != "subscription.created"
            and subscription_id != tenant.subscription_id
        ):
            return "rejected", "Subscription does not match tenant", 422
        elif not redelivered:
            try:
                with transaction.atomic():
                    _update_subscription(tenant, payload)
            except Rejected as exc:
                if event not in RESTRICTING_EVENTS:
                    raise
                # Keep the restriction's time so a same-second restore stays stale.
                EduplusTenant.objects.filter(pk=tenant.pk).update(
                    status_event_ts=timestamp
                )
                return "rejected", str(exc), 422
        elif tenant.subscribed_at is None and payload["subscription"].get(
            "subscribed_at"
        ):
            tenant.subscribed_at = payload["subscription"]["subscribed_at"]
            tenant.save(update_fields=["subscribed_at", "updated_at"])

    if (
        event == "subscription.created"
        and payload["subscription"]["id"] == tenant.subscription_id
        and tenant.admin_bootstrapped_at is None
    ):
        actor = payload.get("actor")
        if (
            not actor
            or actor.get("type") != "user"
            or not (actor.get("user_id") or "").strip()
        ):
            return "incomplete", "Subscription needs a user actor", 422
        _bootstrap(tenant, actor)
    return "applied", "", 200


@transaction.atomic
def process_event(payload):
    row, _ = EduplusWebhookEvent.objects.select_for_update().get_or_create(
        event_id=payload["event_id"],
        defaults={"event": payload["event"], "tenant_id": payload["tenant"]["id"]},
    )
    if row.outcome == "applied":
        return "duplicate", 200
    if row.event != payload["event"] or row.tenant_id != payload["tenant"]["id"]:
        return "rejected", 422
    try:
        with transaction.atomic():
            row.outcome, row.detail, status = _apply(payload)
    except Stale:
        row.outcome, row.detail, status = "stale", "", 200
    except Rejected as exc:
        row.outcome, row.detail, status = "rejected", str(exc), 422
    row.save(update_fields=["outcome", "detail"])
    return row.outcome, status
