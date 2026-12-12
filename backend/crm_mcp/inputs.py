from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from common.utils import LEAD_STATUS
from interactions.models import CALL_OUTCOMES, DIRECTION_CHOICES, KIND_CHOICES
from tasks.models import Task

Name = Annotated[str, Field(min_length=1, max_length=255)]
Notes = Annotated[str, Field(max_length=10000)]
Stage = Annotated[str, Field(min_length=1, max_length=64)]
LeadStatus = Literal[*(k for k, _ in LEAD_STATUS if k != "converted")]


class Inputs(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Record(Inputs):
    id: UUID


class Search(Inputs):
    query: Name | None = Field(default=None, serialization_alias="search")
    limit: int = Field(default=10, ge=1, le=50, strict=True)


class Contacts(Search):
    account_id: UUID | None = Field(default=None, serialization_alias="account")


class Leads(Search):
    status: LeadStatus | None = None


class Opportunities(Contacts):
    stage: Stage | None = None


class CreateLead(Inputs):
    title: Name | None = None
    first_name: Name | None = None
    last_name: Name | None = None
    company_name: Name | None = None
    email: str | None = Field(default=None, max_length=254)
    phone: str | None = Field(default=None, max_length=25)
    job_title: Name | None = None
    status: LeadStatus = "assigned"
    source: Name | None = None
    next_follow_up: date | None = None
    description: Notes | None = None

    @model_validator(mode="after")
    def identifiable(self):
        if not any(
            (
                self.title,
                self.first_name,
                self.last_name,
                self.company_name,
                self.email,
                self.phone,
            )
        ):
            raise ValueError("Include a name, title, company, email or phone.")
        return self


class UpdateOpportunity(Record):
    stage: Stage | None = None
    amount: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    probability: int | None = Field(default=None, ge=0, le=100, strict=True)
    closed_on: date | None = None
    description: Notes | None = None

    @model_validator(mode="after")
    def has_change(self):
        if not self.model_fields_set - {"id"}:
            raise ValueError("Include at least one change.")
        return self


class FollowUp(Inputs):
    kind: Literal[*(k for k, _ in KIND_CHOICES if k != "enquiry")]
    lead: UUID | None = None
    contact: UUID | None = None
    account: UUID | None = None
    opportunity: UUID | None = None
    case: UUID | None = None
    direction: Literal[*(k for k, _ in DIRECTION_CHOICES)] = "outbound"
    outcome: Literal[*(k for k, _ in CALL_OUTCOMES)] | None = None
    occurred_at: datetime | None = None
    duration_seconds: int | None = Field(default=None, ge=0, strict=True)
    subject: str | None = Field(default=None, max_length=200)
    body: Notes | None = None


class CreateTask(Inputs):
    title: str = Field(min_length=1, max_length=200)
    status: Literal[*(k for k, _ in Task.STATUS_CHOICES)] = "New"
    priority: Literal[*(k for k, _ in Task.PRIORITY_CHOICES)] = "Medium"
    due_date: date | None = None
    description: Notes | None = None
    account: UUID | None = None
    opportunity: UUID | None = None
    lead: UUID | None = None
