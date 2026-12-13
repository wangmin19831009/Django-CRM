from typing import NamedTuple

from django.conf import settings
from django.db.models import Q
from django.http import Http404
from django.utils import timezone
from django.utils.translation import gettext
from django.utils.translation import gettext_lazy as _
from rest_framework.permissions import BasePermission
from rest_framework.renderers import JSONRenderer
from rest_framework.views import APIView

from common.models import Org


class NativeSignupAllowed(BasePermission):
    message = _("Sign in and manage your subscription through EduPlus.")

    def has_permission(self, request, view):
        return request.method != "POST" or not settings.EDUPLUS_ENABLED


class EduplusEndpoint(APIView):
    renderer_classes = (JSONRenderer,)
    authentication_classes = ()
    permission_classes = ()

    def initial(self, request, *args, **kwargs):
        if not settings.EDUPLUS_ENABLED:
            raise Http404
        super().initial(request, *args, **kwargs)


def subscribed_orgs():
    orgs = Org.objects.all()
    if not settings.EDUPLUS_ENABLED:
        return orgs
    return orgs.filter(
        Q(eduplus_tenant__expires_at__isnull=True)
        | Q(eduplus_tenant__expires_at__gt=timezone.now()),
        is_active=True,
        eduplus_tenant__app_id=settings.EDUPLUS_APP_ID,
        eduplus_tenant__subscription_status="active",
    )


def subscription_blocked(org_id):
    return settings.EDUPLUS_ENABLED and not subscribed_orgs().filter(pk=org_id).exists()


class AccessDenial(NamedTuple):
    code: str
    detail: str


def access_denial(org):
    if not org.is_active:
        return AccessDenial("org_inactive", gettext("This organization is inactive."))
    if subscription_blocked(org.pk):
        return AccessDenial(
            "subscription_inactive",
            gettext("This organization needs an active EduPlus subscription."),
        )
    return None
