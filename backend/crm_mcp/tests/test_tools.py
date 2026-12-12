from unittest.mock import patch

import pytest
from django.db import connection
from django.http import JsonResponse
from django.utils import translation
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.tokens import AccessToken

from accounts.models import Account
from common.audit_log import SecurityAuditLog
from common.models import Profile
from common.testing import clear_rls_context, rls_org
from contacts.models import Contact
from crm_mcp import api
from eduplus.models import EduplusTenant
from interactions.models import Interaction
from leads.models import Lead
from opportunity.models import Opportunity
from tasks.models import Task


def ok(result):
    assert not result.is_error, result.content
    return result.structured_content


def error(result):
    assert result.is_error and not result.structured_content
    return result.content[0].text


def test_visibility_and_tenant(call, member, admin_user, org_b):
    own = Lead.objects.create(
        org=member.org, created_by=member.user, first_name="Visible"
    )
    hidden = Lead.objects.create(
        org=member.org, created_by=admin_user, first_name="Hidden"
    )
    with rls_org(org_b):
        other = Lead.objects.create(
            org=org_b, created_by=member.user, first_name="Other"
        )
    assert ok(call("crm_get_lead", id=str(own.id)))["first_name"] == "Visible"
    missing = error(call("crm_get_lead", id=str(other.id)))
    assert "not found" in missing.lower() or "no lead" in missing.lower()
    assert error(call("crm_get_lead", id=str(hidden.id))) == missing
    Profile.objects.filter(pk=member.pk).update(role="ADMIN")
    assert ok(call("crm_get_lead", id=str(hidden.id)))["first_name"] == "Hidden"
    assert error(call("crm_get_lead", id=str(other.id))) == missing


@pytest.mark.parametrize("revoke", ["subscription", "membership"])
def test_revoked_after_verification(call, member, revoke):
    # Change state after the SDK admitted the caller, immediately before Django sees the JWT.
    handler = api._handler
    responses = []

    def intercept(environ, start_response):
        token = AccessToken(environ["HTTP_AUTHORIZATION"].split()[1])
        assert token["exp"] - token["iat"] == 60
        if revoke == "subscription":
            EduplusTenant.objects.filter(org=member.org).update(
                subscription_status="suspended"
            )
        else:
            Profile.objects.filter(pk=member.pk).update(is_active=False)
        response = handler(environ, start_response)
        responses.append(response.status_code)
        return response

    with patch.object(api, "_handler", intercept):
        error(call("crm_create_lead", first_name="Blocked"))
    assert responses == [403]
    assert not Lead.objects.exists()


def test_convert_once_and_write_follow_up(call, member):
    lead_id = ok(call("crm_create_lead", first_name="Ada", email="ada@example.org"))[
        "id"
    ]
    assert not OutstandingToken.objects.filter(user=member.user).exists()
    interaction = ok(
        call(
            "crm_record_follow_up",
            lead=lead_id,
            kind="call",
            outcome="connected",
            body="Talked",
        )
    )
    assert Interaction.objects.get(pk=interaction["id"]).logged_by == member
    task = ok(
        call("crm_create_task", lead=lead_id, title="Call again", priority="High")
    )
    assert Task.objects.get(pk=task["id"]).created_by == member.user
    converted = ok(call("crm_convert_lead", id=lead_id))
    assert "already converted" in error(call("crm_convert_lead", id=lead_id))
    assert str(Opportunity.objects.get().id) == converted["opportunity_id"]
    assert (
        SecurityAuditLog.objects.filter(
            event_type="MCP_TOOL_CALL", success=False, metadata__target_id=lead_id
        ).count()
        == 1
    )


def test_deal_patch_and_search(call, member, admin_user):
    account = Account.objects.create(
        org=member.org, name="North", created_by=member.user
    )
    deal = Opportunity.objects.create(
        org=member.org, name="Seat licenses", account=account, created_by=member.user
    )
    hidden = Opportunity.objects.create(
        org=member.org, name="Hidden", created_by=admin_user
    )
    error(call("crm_update_opportunity", id=str(hidden.id), probability=81))
    hidden.refresh_from_db()
    assert hidden.probability != 81
    pipeline = ok(call("crm_get_pipelines"))["pipelines"][0]
    stage = next(s["code"] for s in pipeline["stages"] if s["kind"] == "open")
    ok(
        call(
            "crm_update_opportunity",
            id=str(deal.id),
            stage=stage,
            probability=81,
            amount="123.45",
            description="Changed",
            closed_on="2030-03-01",
        )
    )
    detail = ok(call("crm_get_opportunity", id=str(deal.id)))
    assert detail["probability"] == 81 and detail["description"] == "Changed"
    assert detail["amount"] == "123.45" and detail["closed_on"] == "2030-03-01"
    ok(call("crm_update_opportunity", id=str(deal.id), closed_on=None))
    deal.refresh_from_db()
    assert deal.closed_on is None and deal.probability == 81
    matches = ok(
        call(
            "crm_list_opportunities",
            query="Seat",
            stage=stage,
            account_id=str(account.id),
        )
    )
    assert [row["id"] for row in matches["results"]] == [str(deal.id)]
    assert (
        "stage"
        in error(call("crm_update_opportunity", id=str(deal.id), stage="bogus")).lower()
    )


def test_contact_account_links_and_filters(call, member):
    owner = dict(org=member.org, created_by=member.user)
    account = Account.objects.create(name="North Fields", **owner)
    aid = str(account.id)
    primary = Contact.objects.create(first_name="Alex", account=account, **owner)
    linked = Contact.objects.create(first_name="Alison", **owner)
    account.contacts.add(linked)
    Contact.objects.create(first_name="Albert", **owner)
    assert ok(call("crm_search_accounts", query="Fields"))["results"][0]["id"] == aid
    assert ok(call("crm_get_account", id=aid))["name"] == "North Fields"
    assert ok(call("crm_get_contact", id=str(primary.id)))["first_name"] == "Alex"
    rows = ok(call("crm_list_contacts", query="Al", account_id=aid))["results"]
    assert {row["first_name"] for row in rows} == {"Alex", "Alison"}
    assert len(ok(call("crm_list_contacts", account_id=aid, limit=1))["results"]) == 1


def test_invalid_calls_and_audit(call, member):
    error(call("crm_create_lead", first_name="Secret", org=str(member.org_id)))
    error(call("crm_create_lead", first_name="Secret", status="converted"))
    error(call("crm_list_leads", limit=51))
    error(call("crm_get_account", id="invalid"))
    error(call("crm_delete_everything"))
    assert not Lead.objects.exists()
    rows = SecurityAuditLog.objects.filter(event_type="MCP_TOOL_CALL")
    assert rows.count() == 5 and not rows.filter(success=True).exists()
    assert not rows.filter(metadata__icontains="Secret").exists()
    assert rows.filter(metadata__tool="unknown").count() == 1


def test_drf_errors_and_server_error(call):
    assert "email" in error(call("crm_create_lead", email="invalid")).lower()
    with patch.object(
        api,
        "_handler",
        return_value=JsonResponse({"detail": "internal data"}, status=500),
    ):
        assert error(call("crm_list_leads")) == "CRM request failed."


def test_internal_request_uses_english(member):
    with translation.override("zh-hans"):
        with pytest.raises(api.ApiError) as failure:
            api.request(member, "POST", "tasks/", {"status": "New", "priority": "Low"})
        assert str(failure.value) == "title: This field is required."


@pytest.mark.postgres_only
def test_rls_under_mcp(call, member, org_b):
    if connection.vendor != "postgresql":
        pytest.skip("RLS requires PostgreSQL")
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user"
        )
        assert cursor.fetchone() == (False, False)
    lead = Lead.objects.create(
        org=member.org, first_name="Here", created_by=member.user
    )
    with rls_org(org_b):
        Lead.objects.create(org=org_b, first_name="Elsewhere", created_by=member.user)
    clear_rls_context()
    assert not Lead.objects.exists()
    result = ok(call("crm_list_leads"))
    assert [row["id"] for row in result["results"]] == [str(lead.id)]
    assert not Lead.objects.exists()
