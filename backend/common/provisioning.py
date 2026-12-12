from django.db import transaction

from common.models import Org, Profile
from common.tasks import clear_rls_context, set_rls_context


def create_admin(org, user):
    try:
        set_rls_context(org.pk)
        return Profile.objects.create(user=user, org=org, role="ADMIN", is_active=True)
    finally:
        clear_rls_context()


@transaction.atomic
def create_org(*, admin=None, **fields):
    org = Org.objects.create(**fields)
    profile = create_admin(org, admin) if admin else None
    return org, profile
