from cryptography.fernet import Fernet
from django.conf import settings
from django.db import models


class EduplusTenant(models.Model):
    """Platform mapping outside org RLS because login and provisioning need it to resolve the org."""

    org = models.OneToOneField(
        "common.Org", on_delete=models.PROTECT, related_name="eduplus_tenant"
    )
    tenant_id = models.BigIntegerField(unique=True)
    tenant_code = models.CharField(max_length=255, db_index=True)
    tenant_type = models.CharField(max_length=100, null=True)
    app_id = models.BigIntegerField()
    subscription_id = models.BigIntegerField()
    ended_subscription_ids = models.JSONField(default=list)
    subscription_status = models.CharField(max_length=20)
    status_reason = models.CharField(max_length=255, null=True)
    subscribed_at = models.DateTimeField(null=True)
    expires_at = models.DateTimeField(null=True)
    status_event_ts = models.BigIntegerField()
    admin_bootstrapped_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class EduplusClient(models.Model):
    """Platform credentials outside org RLS because the OIDC exchange precedes authentication."""

    tenant = models.ForeignKey(
        EduplusTenant, on_delete=models.CASCADE, related_name="clients"
    )
    client_id = models.CharField(max_length=255, unique=True)
    secret = models.BinaryField()
    previous_secret = models.BinaryField(null=True)
    previous_secret_expires_at = models.DateTimeField(null=True)
    status = models.CharField(max_length=12, default="active")
    credential_id = models.BigIntegerField(null=True)
    event_ts = models.BigIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tenant"],
                condition=models.Q(status="active"),
                name="eduplus_one_active_client",
            )
        ]

    def set_secret(self, value):
        self.secret = Fernet(settings.EDUPLUS_CREDENTIAL_KEY).encrypt(value.encode())

    def get_secret(self):
        return (
            Fernet(settings.EDUPLUS_CREDENTIAL_KEY).decrypt(bytes(self.secret)).decode()
        )


class EduplusIdentity(models.Model):
    """Global subject mapping outside org RLS because one user can belong to multiple tenants."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    sub = models.CharField(max_length=230, unique=True)
    eduplus_user_id = models.CharField(max_length=255, null=True)

    @staticmethod
    def placeholder(sub):
        return f"eduplus-{sub}@users.invalid"


class EduplusWebhookEvent(models.Model):
    """Platform delivery ledger outside org RLS because deliveries can precede tenant creation."""

    event_id = models.CharField(max_length=255, unique=True)
    event = models.CharField(max_length=64)
    tenant_id = models.BigIntegerField()
    received_at = models.DateTimeField(auto_now_add=True)
    outcome = models.CharField(max_length=16)
    detail = models.CharField(max_length=200, blank=True)
