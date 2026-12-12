from unittest.mock import patch

import pytest
from asgiref.sync import async_to_sync

from common.audit_log import SecurityAuditLog
from crm_mcp.tests.conftest import http, session
from leads.models import Lead

READ = {
    "crm_search_accounts",
    "crm_get_account",
    "crm_list_contacts",
    "crm_get_contact",
    "crm_list_leads",
    "crm_get_lead",
    "crm_list_opportunities",
    "crm_get_opportunity",
    "crm_get_pipelines",
}
WRITE = {
    "crm_create_lead",
    "crm_update_opportunity",
    "crm_record_follow_up",
    "crm_create_task",
    "crm_convert_lead",
}


def test_challenge_and_metadata(config):
    async_to_sync(_discovery)(config)


async def _discovery(config):
    path = "/.well-known/oauth-protected-resource/mcp"
    async with http() as client:
        response = await client.post("/mcp", json={})
        assert response.status_code == 401
        assert (
            f'resource_metadata="https://crm.test{path}"'
            in response.headers["www-authenticate"]
        )
        response = await client.get(path)
        assert response.status_code == 200
        metadata = response.json()
        assert metadata["resource"] == config.EDUPLUS_MCP_RESOURCE
        assert metadata["authorization_servers"] == [config.EDUPLUS_ISSUER]
        assert metadata["bearer_methods_supported"] == ["header"]
        assert (await client.get("/healthz/")).status_code == 200


@pytest.mark.parametrize("version", ["2025-11-25", "2025-06-18"])
def test_protocol(version, token, member, org_b):
    @async_to_sync
    async def run():
        async with session(
            token(), Origin="https://crm.test", org=str(org_b.pk)
        ) as sdk:
            with patch("mcp.client.session.LATEST_HANDSHAKE_VERSION", version):
                init = await sdk.initialize()
            assert init.protocol_version == version
            tools = (await sdk.list_tools()).tools
            assert {t.name for t in tools} == READ | WRITE
            for tool in tools:
                assert tool.input_schema["additionalProperties"] is False
                props = tool.input_schema["properties"]
                if "id" in props:
                    assert props["id"]["format"] == "uuid"
                if "limit" in props:
                    assert props["limit"]["maximum"] == 50
                hints = tool.annotations
                assert hints.read_only_hint == (tool.name in READ)
                assert hints.open_world_hint is False
                if tool.name in WRITE:
                    assert hints.destructive_hint is hints.idempotent_hint is False
            created = await sdk.call_tool(
                "crm_create_lead",
                {"first_name": "River", "description": "private"},
                meta={"org": str(org_b.pk), "role": "ADMIN"},
            )
            assert not created.is_error, created.content
            pk = created.structured_content["id"]
            found = await sdk.call_tool(
                "crm_list_leads", {"query": "River", "limit": 1}
            )
            assert not found.is_error, found.content
            assert [item["id"] for item in found.structured_content["results"]] == [pk]
            assert len(found.content) == 1 and "\n" not in found.content[0].text
            return pk

    pk = run()
    lead = Lead.objects.get(pk=pk)
    assert lead.created_by == member.user and lead.org == member.org
    rows = SecurityAuditLog.objects.filter(event_type="MCP_TOOL_CALL")
    assert rows.count() == 2
    entry = rows.get(metadata__tool="crm_create_lead")
    assert entry.success and entry.org == member.org and entry.user == member.user
    assert entry.metadata == {
        "profile_id": str(member.pk),
        "tool": "crm_create_lead",
        "target_id": pk,
    }
