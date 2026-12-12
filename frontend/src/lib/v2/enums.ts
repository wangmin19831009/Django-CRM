import { m } from '#lib/paraglide/messages.js';
import { localizedLabels } from '#lib/v2/labels.js';
/**
 * v2 enums, mirrored 1:1 from the Django models so the API swap is a
 * field mapping, not a translation.
 *
 *   OPPORTUNITY_TYPES, SOURCES          → backend/common/utils.py
 *   LEAD_STATUS                         → backend/common/utils.py
 *   STATUS_CHOICE, PRIORITY_CHOICE,
 *   CASE_TYPE                           → backend/common/utils.py (cases)
 *   INVOICE_STATUS                      → backend/invoices/models.py
 *   aging_status                        → Opportunity.get_aging_status()
 *                                         returns 'green' | 'yellow' | 'red'
 *
 * TONE is the only place colour is decided. Six tones, and Ember is not one
 * of them. Ember belongs to actions, never to status.
 *   ink   → neutral, structural
 *   slate → nothing to do here (includes aging "green": on pace is the
 *           absence of a problem, not an achievement)
 *   clay  → attention, past expected_days
 *   rust  → overdue, stalled, urgent, lost
 *   moss  → won, paid, completed
 */

export type Tone = 'ink' | 'slate' | 'clay' | 'rust' | 'moss';

/**
 * Deal stages are configured per org and per pipeline (`DealStage`), so there
 * is no stage list here: pages read the stages from the API. What a stage
 * MEANS is its kind, and these two kinds close a deal, whatever the stage is
 * called.
 */
export const CLOSED_KINDS = ['won', 'lost'];

export const OPPORTUNITY_TYPE_LABEL = localizedLabels({
  NEW_BUSINESS: m.enum_opportunity_type_new_business,
  EXISTING_BUSINESS: m.enum_opportunity_type_existing_business,
  RENEWAL: m.enum_opportunity_type_renewal,
  UPSELL: m.enum_opportunity_type_upsell,
  CROSS_SELL: m.enum_opportunity_type_cross_sell
});

/** Opportunity.aging_status. The API returns these three strings verbatim. */
export const AGING_TONE: Record<string, Tone> = { green: 'slate', yellow: 'clay', red: 'rust' };
export const AGING_LABEL = localizedLabels({
  green: m.enum_aging_green,
  yellow: m.enum_aging_yellow,
  red: m.enum_aging_red
});

export const LEAD_STATUS_TONE: Record<string, Tone> = {
  assigned: 'slate',
  'in process': 'ink',
  converted: 'moss',
  recycled: 'slate',
  closed: 'rust'
};

/**
 * common.utils LEAD_STATUS / INDCHOICES: the stored values, verbatim. Lead
 * sources are not here: each org edits its own list, read from the API
 * (`#lib/v2/lead-sources.js`).
 *
 * Labels are separate because these are stored the way somebody typed them in
 * 2015 and SHOUTING an industry at a person is not a design decision.
 */
export const LEAD_STATUSES = ['assigned', 'in process', 'converted', 'recycled', 'closed'];

export const LEAD_STATUS_LABEL = localizedLabels({
  assigned: m.enum_lead_status_assigned,
  'in process': m.enum_lead_status_in_process,
  converted: m.enum_lead_status_converted,
  recycled: m.enum_lead_status_recycled,
  closed: m.enum_lead_status_closed
});

/**
 * The statuses the leads LIST can display. `LeadListView` excludes `converted`
 * outright and splits `closed` into a `close_leads` block the frontend never
 * reads, so offering either as a filter option gives a permanently empty page
 * that reads as "you have none" rather than "this page cannot show them".
 * The full set stays in LEAD_STATUSES for the detail page's status select.
 */
export const LEAD_LIST_STATUSES = ['assigned', 'in process', 'recycled'];

/**
 * Mirrors `leads/workflow.py::IRREVERSIBLE_STATUSES`. A converted lead can be
 * neither re-converted (which would build a second opportunity) nor moved
 * back out (which would orphan the account, contact and opportunity that
 * conversion created). `LeadCreateSerializer.validate_status` refuses both.
 *
 * "closed" is deliberately absent: reopening a closed lead creates nothing and
 * destroys nothing, so it stays an ordinary edit.
 */
export const LEAD_IRREVERSIBLE_STATUSES = ['converted'];

export const INDUSTRIES = [
  'ADVERTISING',
  'AGRICULTURE',
  'APPAREL & ACCESSORIES',
  'AUTOMOTIVE',
  'BANKING',
  'BIOTECHNOLOGY',
  'BUILDING MATERIALS & EQUIPMENT',
  'CHEMICAL',
  'COMPUTER',
  'EDUCATION',
  'ELECTRONICS',
  'ENERGY',
  'ENTERTAINMENT & LEISURE',
  'FINANCE',
  'FOOD & BEVERAGE',
  'GROCERY',
  'HEALTHCARE',
  'INSURANCE',
  'LEGAL',
  'MANUFACTURING',
  'PUBLISHING',
  'REAL ESTATE',
  'SERVICE',
  'SOFTWARE',
  'SPORTS',
  'TECHNOLOGY',
  'TELECOMMUNICATIONS',
  'TELEVISION',
  'TRANSPORTATION',
  'VENTURE CAPITAL'
];

/** "FOOD & BEVERAGE" → "Food & beverage". The value sent to the API is unchanged. */
export const industryLabel = (v: string | null | undefined) =>
  !v ? '' : (INDUSTRY_LABEL[v] ?? v.charAt(0) + v.slice(1).toLowerCase());

export const PRIORITY_TONE: Record<string, Tone> = {
  Urgent: 'rust',
  High: 'clay',
  Normal: 'slate',
  Low: 'slate'
};

export const CASE_STATUS_TONE: Record<string, Tone> = {
  New: 'ink',
  Assigned: 'ink',
  Pending: 'clay',
  Closed: 'moss',
  Rejected: 'rust',
  Duplicate: 'slate'
};

/**
 * What a ticket the viewer may not open is called wherever it still appears.
 *
 * The API keeps such a ticket in place, by id, with `restricted: true` and no
 * name: a node in `/tree/`, or a ticket's `parent_summary`. Shared so the tree,
 * the close confirm step and the parent link all say the same thing.
 */
export const RESTRICTED_TICKET_NAME = m.tickets_restricted({}, { locale: 'en' });

export const INVOICE_STATUS_TONE: Record<string, Tone> = {
  Draft: 'slate',
  Sent: 'ink',
  Viewed: 'ink',
  Paid: 'moss',
  Partially_Paid: 'clay',
  Overdue: 'rust',
  Pending: 'clay',
  Cancelled: 'slate'
};

/** INVOICE_STATUS uses an underscore on the wire; never show it to a person. */
export const invoiceStatusLabel = (s: string | null | undefined) =>
  s ? (INVOICE_STATUS_LABEL[s] ?? s.replace(/_/g, ' ')) : '';

/**
 * tasks.Task.STATUS_CHOICES / PRIORITY_CHOICES.
 *
 * Note the trap: a Task's priority is Low/Medium/High, while a Case's is
 * Low/Normal/High/Urgent. They are different enums on different models and
 * "Medium" is not a valid case priority. Keeping them in separate maps means
 * a mismatch is a missing key you can see, not a silently unstyled pill.
 */
export const TASK_STATUS = ['New', 'In Progress', 'Completed'];
export const TASK_STATUS_TONE: Record<string, Tone> = {
  New: 'slate',
  'In Progress': 'ink',
  Completed: 'moss'
};

export const TASK_PRIORITY = ['Low', 'Medium', 'High'];
export const TASK_PRIORITY_TONE: Record<string, Tone> = {
  Low: 'slate',
  Medium: 'slate',
  High: 'clay'
};

/**
 * cases.Solution.STATUS_CHOICES, plus the separate is_published flag.
 *
 * Status and published are two different facts: an article can be approved
 * and still unpublished. v1 showed only one of them, so "approved" articles
 * customers could not see looked live. Both are surfaced here.
 */
export const SOLUTION_STATUS = ['draft', 'reviewed', 'approved'];
export const SOLUTION_STATUS_LABEL = localizedLabels({
  draft: m.enum_solution_status_draft,
  reviewed: m.enum_solution_status_reviewed,
  approved: m.enum_solution_status_approved
});
export const SOLUTION_STATUS_TONE: Record<string, Tone> = {
  draft: 'slate',
  reviewed: 'clay',
  approved: 'moss'
};

/**
 * opportunity.SalesGoal, GOAL_TYPES and PERIOD_TYPES from common/utils.py.
 *
 * The status values are the four SalesGoal.status returns, and the labels say
 * what they mean rather than repeating the wire value: "behind" alone does not
 * tell you behind on what. They are pace judgements, not percentages.
 */
export const GOAL_TYPE_LABEL = localizedLabels({
  REVENUE: m.enum_goal_type_revenue,
  DEALS_CLOSED: m.enum_goal_type_deals_closed,
  ACTIVITIES: m.enum_goal_type_activities
});

/** Opportunity types, for the per-goal weighting on a revenue or deals goal. */
export const DEAL_TYPE_LABEL = localizedLabels({
  NEW_BUSINESS: m.enum_deal_type_new_business,
  EXISTING_BUSINESS: m.enum_deal_type_existing_business,
  RENEWAL: m.enum_deal_type_renewal,
  UPSELL: m.enum_deal_type_upsell,
  CROSS_SELL: m.enum_deal_type_cross_sell
});

export const PERIOD_TYPE_LABEL = localizedLabels({
  MONTHLY: m.enum_period_type_monthly,
  QUARTERLY: m.enum_period_type_quarterly,
  YEARLY: m.enum_period_type_yearly,
  CUSTOM: m.enum_period_type_custom
});

export const GOAL_STATUS_LABEL = localizedLabels({
  completed: m.enum_goal_status_completed,
  on_track: m.enum_goal_status_on_track,
  at_risk: m.enum_goal_status_at_risk,
  behind: m.enum_goal_status_behind
});

export const GOAL_STATUS_TONE: Record<string, Tone> = {
  completed: 'moss',
  on_track: 'slate',
  at_risk: 'clay',
  behind: 'rust'
};

/** cases.approvals: APPROVAL_STATE_CHOICES. */
export const APPROVAL_STATE_LABEL = localizedLabels({
  pending: m.enum_approval_state_pending,
  approved: m.enum_approval_state_approved,
  rejected: m.enum_approval_state_rejected,
  cancelled: m.enum_approval_state_cancelled
});

export const APPROVAL_STATE_TONE: Record<string, Tone> = {
  pending: 'clay',
  approved: 'moss',
  rejected: 'rust',
  cancelled: 'slate'
};

/**
 * invoices.ESTIMATE_STATUS, its own enum, not the invoice one. There is no
 * Paid estimate and no Accepted invoice; keeping the maps apart makes a
 * mix-up show up as a missing key instead of an unstyled pill.
 *
 * Accepted is moss because the customer said yes. Whether it has been turned
 * into an invoice yet is a separate fact, and the list shows it separately.
 * A green pill on money nobody has billed is exactly the wrong reassurance.
 */
export const ESTIMATE_STATUS_TONE: Record<string, Tone> = {
  Draft: 'slate',
  Sent: 'ink',
  Viewed: 'ink',
  Accepted: 'moss',
  Declined: 'rust',
  Expired: 'clay'
};

/** invoices.RECURRING_FREQUENCIES; CUSTOM carries its interval in custom_days. */
export const RECURRING_FREQUENCY_LABEL = localizedLabels({
  WEEKLY: m.enum_recurring_frequency_weekly,
  BIWEEKLY: m.enum_recurring_frequency_biweekly,
  MONTHLY: m.enum_recurring_frequency_monthly,
  QUARTERLY: m.enum_recurring_frequency_quarterly,
  SEMI_ANNUALLY: m.enum_recurring_frequency_semi_annually,
  YEARLY: m.enum_recurring_frequency_yearly,
  CUSTOM: m.enum_recurring_frequency_custom
});

export const PAYMENT_TERMS_LABEL = localizedLabels({
  DUE_ON_RECEIPT: m.enum_payment_terms_due_on_receipt,
  NET_15: m.enum_payment_terms_net_15,
  NET_30: m.enum_payment_terms_net_30,
  NET_45: m.enum_payment_terms_net_45,
  NET_60: m.enum_payment_terms_net_60,
  CUSTOM: m.enum_payment_terms_custom
});

/**
 * common.Profile.role. Two values, and that is the whole set. ADMIN and USER.
 * Role is server-derived from the profile; nothing the browser sends decides
 * it. This map exists to label a value the API gave us, never to offer one.
 */
export const ROLE_LABEL = localizedLabels({
  ADMIN: m.enum_role_admin,
  USER: m.enum_role_user
});
export const ROLE_TONE: Record<string, Tone> = { ADMIN: 'clay', USER: 'slate' };

/* ── ticket handling configuration ──────────────────────────────────────── */

/**
 * cases.RoutingRule.STRATEGY_CHOICES. The model's own labels read like field
 * documentation ("Round-robin within target_assignees"); these read like the
 * sentence the rule performs, because they sit next to the target list that
 * completes them.
 */
export const ROUTING_STRATEGY_LABEL = localizedLabels({
  direct: m.enum_routing_strategy_direct,
  round_robin: m.enum_routing_strategy_round_robin,
  least_busy: m.enum_routing_strategy_least_busy,
  by_team: m.enum_routing_strategy_by_team
});

/** Standalone names for the strategy select. `ROUTING_STRATEGY_LABEL` above
 *  is a sentence fragment that runs into the target names on the rule card,
 *  so it cannot double as an option label. */
export const ROUTING_STRATEGY_NAME = localizedLabels({
  direct: m.enum_routing_strategy_name_direct,
  round_robin: m.enum_routing_strategy_name_round_robin,
  least_busy: m.enum_routing_strategy_name_least_busy,
  by_team: m.enum_routing_strategy_name_by_team
});

/** Fields a routing condition can test, in the words the rest of the app uses. */
export const CONDITION_FIELD_LABEL = localizedLabels({
  priority: m.enum_condition_field_priority,
  case_type: m.enum_condition_field_case_type,
  account: m.enum_condition_field_account,
  tags: m.enum_condition_field_tags,
  from_email_domain: m.enum_condition_field_from_email_domain,
  mailbox_id: m.enum_condition_field_mailbox_id
});

export const CONDITION_OP_LABEL = localizedLabels({
  eq: m.enum_condition_op_eq,
  in: m.enum_condition_op_in,
  contains: m.enum_condition_op_contains,
  regex: m.enum_condition_op_regex
});

/** cases.EscalationPolicy.ACTION_CHOICES. */
export const ESCALATION_ACTION_LABEL = localizedLabels({
  notify: m.enum_escalation_action_notify,
  reassign: m.enum_escalation_action_reassign,
  notify_and_reassign: m.enum_escalation_action_notify_and_reassign
});

/** cases.EscalationPolicy priorities, worst first. This is the display order
 *  the escalation page sorts by, not the model's `ordering = ("priority",)`,
 *  which sorts the CharField alphabetically and puts Low between High and
 *  Normal. Imported by both the page and `lib/server/v2/escalation.js`. */
export const ESCALATION_PRIORITIES = ['Urgent', 'High', 'Normal', 'Low'];

/** cases/workflow.py DEFAULT_FIRST_RESPONSE_SLA, DEFAULT_RESOLUTION_SLA and
 *  DEFAULT_NEXT_RESPONSE_SLA, in hours. What a case gets when its org has not
 *  set a target of its own, so the settings form shows these as the placeholder
 *  behind an empty input rather than leaving "blank" looking like "no SLA at
 *  all". */
export const DEFAULT_SLA_HOURS: Record<
  string,
  { first_response: number; resolution: number; next_response: number }
> = {
  Urgent: { first_response: 1, resolution: 4, next_response: 1 },
  High: { first_response: 4, resolution: 24, next_response: 4 },
  Normal: { first_response: 8, resolution: 48, next_response: 8 },
  Low: { first_response: 24, resolution: 72, next_response: 24 }
};

/** cases.InboundMailbox.PROVIDER_CHOICES, only SES ships today. */
export const MAILBOX_PROVIDER_LABEL = localizedLabels({
  ses: m.enum_mailbox_provider_ses,
  mailgun: m.enum_mailbox_provider_mailgun,
  postmark: m.enum_mailbox_provider_postmark,
  imap: m.enum_mailbox_provider_imap
});

/* ── vocabulary ─────────────────────────────────────────────────────────── */

/** common.CustomFieldDefinition.FIELD_TYPE_CHOICES. */
export const FIELD_TYPE_LABEL = localizedLabels({
  text: m.enum_field_type_text,
  textarea: m.enum_field_type_textarea,
  number: m.enum_field_type_number,
  dropdown: m.enum_field_type_dropdown,
  date: m.enum_field_type_date,
  checkbox: m.enum_field_type_checkbox
});

/** The statuses a reopened ticket may come back as.
 *
 * `ReopenPolicySerializer.NON_TERMINAL_STATUSES` in
 * `backend/cases/serializer.py` is the authority and rejects anything else.
 * Reopening into a terminal status would close the ticket again on arrival,
 * so the model's own choice list, which also carries Closed, Rejected and
 * Duplicate, is not the list to offer.
 */
export const REOPEN_TO_STATUSES = ['New', 'Assigned', 'Pending'];

/** Plural forms for the target model, for reading in a heading. */
export const TARGET_MODEL_LABEL = localizedLabels({
  Account: m.enum_target_model_account,
  Case: m.enum_target_model_case,
  Contact: m.enum_target_model_contact,
  Estimate: m.enum_target_model_estimate,
  Invoice: m.enum_target_model_invoice,
  Lead: m.enum_target_model_lead,
  Opportunity: m.enum_target_model_opportunity,
  Project: m.enum_target_model_project,
  RecurringInvoice: m.enum_target_model_recurring_invoice,
  Task: m.enum_target_model_task
});

export const MACRO_SCOPE_LABEL = localizedLabels({
  org: m.enum_macro_scope_org,
  personal: m.enum_macro_scope_personal
});

/* ── board ──────────────────────────────────────────────────────────────── */

/**
 * tasks.BoardTask.PRIORITY_CHOICES. Lowercase, and a different set from
 * TASK_PRIORITY (Low/Medium/High) and PRIORITY_TONE (Urgent/High/Normal/Low).
 * Three enums for one word across three models; keep them apart.
 */
export const BOARD_PRIORITY_LABEL = localizedLabels({
  low: m.enum_board_priority_low,
  medium: m.enum_board_priority_medium,
  high: m.enum_board_priority_high,
  urgent: m.enum_board_priority_urgent
});
export const BOARD_PRIORITY_TONE: Record<string, Tone> = {
  low: 'slate',
  medium: 'slate',
  high: 'clay',
  urgent: 'rust'
};

/** tasks.BoardMember.ROLE_CHOICES, board-local, unrelated to Profile.role. */
export const BOARD_ROLE_LABEL = localizedLabels({
  owner: m.enum_board_role_owner,
  admin: m.enum_board_role_admin,
  member: m.enum_board_role_member
});

/**
 * Option lists for the list-page filters. Values are what goes on the wire;
 * labels are derived where they differ.
 *
 * CASE_PRIORITIES is not TASK_PRIORITY. A Case is Low/Normal/High/Urgent and a
 * Task is Low/Medium/High: "Medium" is not a valid case priority and "Normal"
 * is not a valid task priority. See the note at TASK_STATUS above.
 */
export const CASE_PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];
export const CASE_TYPES = ['Question', 'Incident', 'Problem'];
export const CASE_STATUSES = ['New', 'Assigned', 'Pending', 'Closed', 'Rejected', 'Duplicate'];
export const INVOICE_STATUSES = [
  'Draft',
  'Sent',
  'Viewed',
  'Paid',
  'Partially_Paid',
  'Overdue',
  'Pending',
  'Cancelled'
];
export const ESTIMATE_STATUSES = ['Draft', 'Sent', 'Viewed', 'Accepted', 'Declined', 'Expired'];
export const DOCUMENT_STATUSES = ['active', 'inactive'];

export const CASE_PRIORITY_LABEL = localizedLabels({
  Low: m.enum_case_priority_low,
  Normal: m.enum_case_priority_normal,
  High: m.enum_case_priority_high,
  Urgent: m.enum_case_priority_urgent
});

export const CASE_TYPE_LABEL = localizedLabels({
  Question: m.enum_case_type_question,
  Incident: m.enum_case_type_incident,
  Problem: m.enum_case_type_problem
});

export const CASE_STATUS_LABEL = localizedLabels({
  New: m.enum_case_status_new,
  Assigned: m.enum_case_status_assigned,
  Pending: m.enum_case_status_pending,
  Closed: m.enum_case_status_closed,
  Rejected: m.enum_case_status_rejected,
  Duplicate: m.enum_case_status_duplicate
});

export const TASK_STATUS_LABEL = localizedLabels({
  New: m.enum_task_status_new,
  'In Progress': m.enum_task_status_in_progress,
  Completed: m.enum_task_status_completed
});

export const TASK_PRIORITY_LABEL = localizedLabels({
  Low: m.enum_task_priority_low,
  Medium: m.enum_task_priority_medium,
  High: m.enum_task_priority_high
});

export const INVOICE_STATUS_LABEL = localizedLabels({
  Draft: m.enum_invoice_status_draft,
  Sent: m.enum_invoice_status_sent,
  Viewed: m.enum_invoice_status_viewed,
  Paid: m.enum_invoice_status_paid,
  Partially_Paid: m.enum_invoice_status_partially_paid,
  Overdue: m.enum_invoice_status_overdue,
  Pending: m.enum_invoice_status_pending,
  Cancelled: m.enum_invoice_status_cancelled
});

export const ESTIMATE_STATUS_LABEL = localizedLabels({
  Draft: m.enum_estimate_status_draft,
  Sent: m.enum_estimate_status_sent,
  Viewed: m.enum_estimate_status_viewed,
  Accepted: m.enum_estimate_status_accepted,
  Declined: m.enum_estimate_status_declined,
  Expired: m.enum_estimate_status_expired
});

export const DOCUMENT_STATUS_LABEL = localizedLabels({
  active: m.enum_document_status_active,
  inactive: m.enum_document_status_inactive
});

export const INDUSTRY_LABEL = localizedLabels({
  ADVERTISING: m.enum_industry_advertising,
  AGRICULTURE: m.enum_industry_agriculture,
  'APPAREL & ACCESSORIES': m.enum_industry_apparel_accessories,
  AUTOMOTIVE: m.enum_industry_automotive,
  BANKING: m.enum_industry_banking,
  BIOTECHNOLOGY: m.enum_industry_biotechnology,
  'BUILDING MATERIALS & EQUIPMENT': m.enum_industry_building_materials_equipment,
  CHEMICAL: m.enum_industry_chemical,
  COMPUTER: m.enum_industry_computer,
  EDUCATION: m.enum_industry_education,
  ELECTRONICS: m.enum_industry_electronics,
  ENERGY: m.enum_industry_energy,
  'ENTERTAINMENT & LEISURE': m.enum_industry_entertainment_leisure,
  FINANCE: m.enum_industry_finance,
  'FOOD & BEVERAGE': m.enum_industry_food_beverage,
  GROCERY: m.enum_industry_grocery,
  HEALTHCARE: m.enum_industry_healthcare,
  INSURANCE: m.enum_industry_insurance,
  LEGAL: m.enum_industry_legal,
  MANUFACTURING: m.enum_industry_manufacturing,
  PUBLISHING: m.enum_industry_publishing,
  'REAL ESTATE': m.enum_industry_real_estate,
  SERVICE: m.enum_industry_service,
  SOFTWARE: m.enum_industry_software,
  SPORTS: m.enum_industry_sports,
  TECHNOLOGY: m.enum_industry_technology,
  TELECOMMUNICATIONS: m.enum_industry_telecommunications,
  TELEVISION: m.enum_industry_television,
  TRANSPORTATION: m.enum_industry_transportation,
  'VENTURE CAPITAL': m.enum_industry_venture_capital
});
