from datetime import UTC

from django.conf import settings
from django.core.validators import RegexValidator
from rest_framework import serializers

NOTICES = ("subscription.expiring", "subscription.plan_changed")
STATUS_EVENTS = {
    "subscription.suspended": "suspended",
    "subscription.reactivated": "active",
    "subscription.terminated": "terminated",
    "subscription.expired": "expired",
    "subscription.renewed": "active",
}
CREDENTIAL_EVENTS = (
    "credential.created",
    "credential.rotated",
    "credential.revoked",
    "credential.repaired",
)


class Number(serializers.IntegerField):
    def __init__(self, **kwargs):
        super().__init__(min_value=0, max_value=2**63 - 1, **kwargs)

    def to_internal_value(self, data):
        if type(data) is not int:
            self.fail("invalid")
        return super().to_internal_value(data)


class Text(serializers.CharField):
    def __init__(self, max_length=255, **kwargs):
        super().__init__(trim_whitespace=False, max_length=max_length, **kwargs)

    def to_internal_value(self, data):
        if not isinstance(data, str) or (not self.allow_blank and not data.strip()):
            self.fail("invalid")
        return super().to_internal_value(data)


class Tenant(serializers.Serializer):
    id = Number()
    code = Text(required=False, allow_null=True)
    name = Text(required=False, allow_null=True, allow_blank=True)
    tenant_type = Text(100, required=False, allow_null=True, allow_blank=True)


class App(serializers.Serializer):
    id = Number()


class Subscription(serializers.Serializer):
    id = Number(allow_null=True)
    status = serializers.ChoiceField(
        choices=["active", "suspended", "expired", "terminated"],
        required=False,
        allow_null=True,  # credential events carry the subscription with a null status
    )
    status_reason = Text(required=False, allow_null=True, allow_blank=True)
    subscribed_at = serializers.DateTimeField(
        default_timezone=UTC, allow_null=True, required=False
    )
    expires_at = serializers.DateTimeField(
        default_timezone=UTC, allow_null=True, required=False
    )


class OAuthClient(serializers.Serializer):
    client_id = Text()
    client_secret = Text(4096, write_only=True)
    token_endpoint = Text(2048)
    jwks_uri = Text(2048)

    def validate(self, attrs):
        for field in ("token_endpoint", "jwks_uri"):
            if not attrs[field].startswith(settings.EDUPLUS_ISSUER.rstrip("/") + "/"):
                raise serializers.ValidationError("Unexpected issuer")
        return attrs


class Credential(serializers.Serializer):
    id = Number(required=False, allow_null=True)
    client_id = Text()
    new_secret = Text(4096, write_only=True, required=False, allow_null=True)
    previous_secret_expires_at = serializers.DateTimeField(
        default_timezone=UTC, required=False, allow_null=True
    )


class Actor(serializers.Serializer):
    type = Text(required=False, allow_null=True, allow_blank=True)
    user_id = Text(
        230,
        required=False,
        allow_null=True,
        allow_blank=True,
        validators=[RegexValidator(r"^(?:[^\s@]+|\s+)\Z")],
    )
    eduplus_user_id = Text(required=False, allow_null=True)


class WebhookPayload(serializers.Serializer):
    event_id = Text()
    event = serializers.ChoiceField(
        choices=["subscription.created", *NOTICES, *STATUS_EVENTS, *CREDENTIAL_EVENTS]
    )
    timestamp = Number()
    tenant = Tenant()
    app = App()
    subscription = Subscription()
    # EduPlus2 sends the fields an event does not use as null; validate() requires each
    # where its event needs it.
    oauth_client = OAuthClient(required=False, allow_null=True)
    credential = Credential(required=False, allow_null=True)
    actor = Actor(required=False, allow_null=True)

    def validate(self, attrs):
        event = attrs["event"]
        if (
            event != self.context["event"]
            or attrs["app"]["id"] != settings.EDUPLUS_APP_ID
        ):
            raise serializers.ValidationError("Event or app mismatch")
        if event in CREDENTIAL_EVENTS:
            credential = attrs.get("credential")
            if not credential:
                raise serializers.ValidationError("Missing credential")
            if event in (
                "credential.created",
                "credential.rotated",
            ) and not credential.get("new_secret"):
                raise serializers.ValidationError("Missing new secret")
            if event == "credential.rotated" and not credential.get(
                "previous_secret_expires_at"
            ):
                raise serializers.ValidationError("Missing rotation expiry")
            return attrs

        sub = attrs["subscription"]
        if sub["id"] is None or sub.get("status") is None:
            raise serializers.ValidationError("Missing subscription")
        if (
            event == "subscription.expired"
            and sub["status"] == "terminated"
            and sub.get("status_reason") == "expired"
        ):
            sub["status"] = "expired"
        if event == "subscription.terminated" and sub["status"] == "expired":
            sub["status"] = "terminated"
        if event in STATUS_EVENTS and sub["status"] != STATUS_EVENTS[event]:
            raise serializers.ValidationError("Inconsistent subscription status")
        if event == "subscription.renewed" and sub.get("expires_at") is None:
            raise serializers.ValidationError("Missing renewal expiry")
        if event == "subscription.created":
            if sub["status"] == "expired":
                raise serializers.ValidationError("Inconsistent subscription status")
            if not attrs["tenant"].get("code") or not attrs.get("oauth_client"):
                raise serializers.ValidationError("Missing tenant code or client")
        return attrs
