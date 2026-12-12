from dataclasses import dataclass
from functools import cached_property
from uuid import UUID

from mcp import types
from pydantic import ValidationError

from common.audit_log import audit_log
from crm_mcp import api, inputs


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    inputs: type[inputs.Inputs]
    method: str
    path: str
    fields: str
    detail: str | None = None

    @cached_property
    def schema(self):
        read = self.method == "GET"
        return types.Tool(
            name=self.name,
            description=self.description,
            input_schema=self.inputs.model_json_schema(),
            annotations=types.ToolAnnotations(
                read_only_hint=read,
                open_world_hint=False,
                destructive_hint=False,
                idempotent_hint=read,
            ),
        )

    def project(self, data, limit):
        if self.detail:
            data = data[self.detail]
        if limit is None:
            return {key: data[key] for key in self.fields.split()}
        if self.path == "accounts/":
            rows = (
                data["active_accounts"]["open_accounts"]
                + data["closed_accounts"]["close_accounts"]
            )
        elif self.path == "leads/":
            rows = data["open_leads"]["open_leads"] + data["close_leads"]["close_leads"]
        elif self.path == "opportunities/":
            rows = data["opportunities"]
        else:
            rows = data["results"]
        return {
            "results": [
                {key: row[key] for key in self.fields.split()} for row in rows[:limit]
            ]
        }


ACCOUNT = "id name email phone website industry city is_active"
CONTACT = "id first_name last_name email phone title account linked_accounts do_not_call is_active"
LEAD = "id title first_name last_name company_name email phone status next_follow_up"
DEAL = (
    "id name account pipeline stage stage_label amount currency probability closed_on"
)

TOOLS = {
    t.name: t
    for t in (
        Tool(
            "crm_search_accounts",
            "Find accounts by name.",
            inputs.Search,
            "GET",
            "accounts/",
            ACCOUNT,
        ),
        Tool(
            "crm_get_account",
            "Get an account by ID.",
            inputs.Record,
            "GET",
            "accounts/{id}/",
            ACCOUNT + " description",
            "account_obj",
        ),
        Tool(
            "crm_list_contacts",
            "Find contacts by name, email, phone or linked account.",
            inputs.Contacts,
            "GET",
            "contacts/",
            CONTACT,
        ),
        Tool(
            "crm_get_contact",
            "Get a contact by ID.",
            inputs.Record,
            "GET",
            "contacts/{id}/",
            CONTACT + " description",
            "contact_obj",
        ),
        Tool(
            "crm_list_leads",
            "Find unconverted leads by name, company, email or status.",
            inputs.Leads,
            "GET",
            "leads/",
            LEAD,
        ),
        Tool(
            "crm_get_lead",
            "Get a lead by ID.",
            inputs.Record,
            "GET",
            "leads/{id}/",
            LEAD + " source description",
            "lead_obj",
        ),
        Tool(
            "crm_list_opportunities",
            "Find deals by name, stage code or account.",
            inputs.Opportunities,
            "GET",
            "opportunities/",
            DEAL,
        ),
        Tool(
            "crm_get_opportunity",
            "Get a deal by ID.",
            inputs.Record,
            "GET",
            "opportunities/{id}/",
            DEAL + " description",
            "opportunity_obj",
        ),
        Tool(
            "crm_get_pipelines",
            "List deal pipelines and their stage codes.",
            inputs.Inputs,
            "GET",
            "opportunities/pipelines/",
            "pipelines",
        ),
        Tool(
            "crm_create_lead",
            "Create a lead. Include a name, title, company, email or phone.",
            inputs.CreateLead,
            "POST",
            "leads/",
            "id message",
        ),
        Tool(
            "crm_update_opportunity",
            "Update a deal. Use a stage code from its pipeline.",
            inputs.UpdateOpportunity,
            "PATCH",
            "opportunities/{id}/",
            "message",
        ),
        Tool(
            "crm_record_follow_up",
            "Log an interaction on exactly one lead, contact, account, opportunity or case. Does not send a message.",
            inputs.FollowUp,
            "POST",
            "interactions/",
            "id kind direction occurred_at home",
        ),
        Tool(
            "crm_create_task",
            "Create a task with at most one linked record.",
            inputs.CreateTask,
            "POST",
            "tasks/",
            "id message",
        ),
        Tool(
            "crm_convert_lead",
            "Convert a lead with an email. Returns the account and any contact and deal IDs.",
            inputs.Record,
            "PATCH",
            "leads/{id}/",
            "message account_id contact_id opportunity_id",
        ),
    )
}


def _error(message):
    return types.CallToolResult(
        is_error=True, content=[types.TextContent(text=" ".join(message.splitlines()))]
    )


def execute(profile, name, arguments):
    tool = TOOLS.get(name)
    target_id = None
    success = False
    try:
        if not tool:
            return _error("Unknown CRM tool.")
        try:
            validated = tool.inputs.model_validate(arguments)
            # Explicit null clears nullable deal fields. Omitted fields stay unchanged.
            if isinstance(validated, inputs.UpdateOpportunity):
                args = validated.model_dump(mode="json", exclude_unset=True)
            else:
                args = validated.model_dump(
                    mode="json", by_alias=True, exclude_none=True
                )
        except ValidationError as exc:
            error = exc.errors(include_input=False)[0]
            field = ".".join(map(str, error["loc"]))
            return _error(f"{field or 'arguments'}: {error['msg']}")

        target_id = args.pop("id", None)
        if name == "crm_convert_lead":
            args["status"] = "converted"
        data = api.request(profile, tool.method, tool.path.format(id=target_id), args)
        result = tool.project(data, args.get("limit"))
        if "id" in result:
            target_id = str(UUID(result["id"]))
        if "results" in result:
            text = f"{len(result['results'])} {tool.path.strip('/')} returned."
        elif "pipelines" in result:
            text = f"{len(result['pipelines'])} pipelines returned."
        elif tool.detail:
            person = " ".join(
                filter(None, (result.get("first_name"), result.get("last_name")))
            )
            label = (
                result.get("name")
                or person
                or result.get("title")
                or result.get("email")
                or target_id
            )
            text = " ".join(
                f"{tool.detail.removesuffix('_obj').title()}: {label}".splitlines()
            )
        elif name == "crm_record_follow_up":
            text = f"Logged {result['direction']} {result['kind']} on {result['home']}."
        else:
            text = result["message"]
        response = types.CallToolResult(
            structured_content=result, content=[types.TextContent(text=text)]
        )
        success = True
        return response
    except api.ApiError as exc:
        return _error(str(exc))
    except Exception:
        return _error("CRM request failed.")
    finally:
        audit_log.mcp_tool_call(
            profile, tool.name if tool else "unknown", target_id, success
        )
