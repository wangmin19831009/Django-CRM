import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { localizedLabels } from '#lib/v2/labels.js';
/**
 * Projects: labels, the budget burn, the notification sentence, and the
 * bodies the project forms send.
 *
 * Browser-safe: no server or framework imports, so pages, server modules and
 * tests share it. Every rule here is a hint for the form; the API checks each
 * one again.
 */
import { missingOptions } from '#lib/v2/pickers.js';
import { money } from '#lib/v2/format.js';
import type { FormBody } from '#lib/api-helpers.js';
import type { components } from '#lib/api-schema.js';

type Grouping = NonNullable<
  components['schemas']['InvoiceFromTimeEntriesRequestRequest']['group_by']
>;

export const PROJECT_STATUSES = ['active', 'on_hold', 'completed', 'cancelled'];

export const PROJECT_STATUS_LABEL = localizedLabels({
  active: m.projects_status_active,
  on_hold: m.projects_status_on_hold,
  completed: m.projects_status_completed,
  cancelled: m.projects_status_cancelled
});

export const PROJECT_STATUS_TONE: Record<string, 'ink' | 'slate' | 'clay' | 'rust' | 'moss'> = {
  active: 'ink',
  on_hold: 'clay',
  completed: 'moss',
  cancelled: 'slate'
};

export const BILLING_TYPES = ['time_and_materials', 'fixed_fee', 'retainer', 'non_billable'];

export const BILLING_TYPE_LABEL = localizedLabels({
  time_and_materials: m.projects_billing_time_and_materials,
  fixed_fee: m.projects_billing_fixed_fee,
  retainer: m.projects_billing_retainer,
  non_billable: m.projects_billing_non_billable
});

/** How a bill of time groups its lines; `entry` is the API's default. */
export const BILL_GROUPINGS: { value: Grouping; label: string }[] = [
  {
    value: 'single',
    get label() {
      return m.work_projects_group_single();
    }
  },
  {
    value: 'person',
    get label() {
      return m.work_projects_group_person();
    }
  },
  {
    value: 'task',
    get label() {
      return m.work_projects_group_task();
    }
  },
  {
    value: 'entry',
    get label() {
      return m.work_projects_group_entry();
    }
  }
];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): boolean {
  return typeof value === 'string' && UUID.test(value);
}

/** A grouping the API takes, else its default. */
export function billGrouping(value: unknown): Grouping {
  return BILL_GROUPINGS.find((g) => g.value === value)?.value ?? 'entry';
}

/** A `YYYY-MM-DD` the form may send, else null. */
export function isoDateOrNull(value: unknown): string | null {
  return typeof value === 'string' && ISO_DATE.test(value) ? value : null;
}

/** Decimal hours as the page writes time: "40h", "12h 30m", "45m". */
export function hoursText(hours: number | string | null | undefined): string {
  const n = Number(hours ?? 0);
  if (!Number.isFinite(n) || n <= 0) return m.projects_duration_hours({ hours: 0 });
  const minutes = Math.round(n * 60);
  const h = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!h) return m.projects_duration_minutes({ minutes: remainder });
  return remainder
    ? m.projects_duration_hours_minutes({ hours: h, minutes: remainder })
    : m.projects_duration_hours({ hours: h });
}

/**
 * The tone for a share of a budget used: quiet below 80%, clay from 80%, rust
 * from 100%, matching the two notification levels.
 */
export function burnTone(percent: number | null | undefined): 'slate' | 'clay' | 'rust' | null {
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
  if (percent >= 100) return 'rust';
  if (percent >= 80) return 'clay';
  return 'slate';
}

/**
 * One budget's meter, or null without that budget (the API sends a null
 * percent then). The bar stops at full; the label carries the overrun.
 */
export function burnMeter(
  percent: number | null | undefined
): { percent: number; width: number; tone: 'slate' | 'clay' | 'rust' } | null {
  const tone = burnTone(percent);
  if (!tone) return null;
  const p = percent as number;
  return { percent: p, width: Math.max(0, Math.min(100, p)), tone };
}

/**
 * The meter a list row shows: whichever budget is nearer to running out, and
 * what it measures. Null for a project with neither budget.
 */
export function rowBurn(
  burn: { hours_percent?: number | null; amount_percent?: number | null } | null | undefined
): {
  kind: 'hours' | 'amount';
  label: string;
  percent: number;
  width: number;
  tone: 'slate' | 'clay' | 'rust';
} | null {
  const hours = burnMeter(burn?.hours_percent);
  const amount = burnMeter(burn?.amount_percent);
  const pick = hours && (!amount || hours.percent >= amount.percent) ? 'hours' : 'amount';
  const meter = pick === 'hours' ? hours : amount;
  if (!meter) return null;
  return {
    kind: pick,
    label:
      pick === 'hours'
        ? m.work_projects_budget_hours_percent({ percent: meter.percent })
        : m.work_projects_budget_amount_percent({ percent: meter.percent }),
    ...meter
  };
}

/**
 * The sentence for a `project.budget` notification, or null for data of the
 * wrong shape (the row then keeps its generic copy).
 */
export function budgetNotificationText(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const { kind, percent, project } = data as Record<string, unknown>;
  if (kind !== 'hours' && kind !== 'amount') return null;
  if (typeof project !== 'string' || !project.trim()) return null;
  if (typeof percent !== 'number' || !Number.isFinite(percent) || percent <= 0) return null;
  if (percent >= 100) {
    return kind === 'hours'
      ? m.projects_budget_hours_exhausted({ project })
      : m.projects_budget_amount_exhausted({ project });
  }
  const inputs = { project, percent: Math.round(percent) };
  return kind === 'hours'
    ? m.projects_budget_hours_at_percent(inputs)
    : m.projects_budget_amount_at_percent(inputs);
}

/**
 * A money or hours field as the API takes it: a string with two places, null
 * for blank, or undefined when it is not a number of zero or more.
 */
function decimalOrNull(raw: unknown): string | null | undefined {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n.toFixed(2);
}

const DECIMAL_ERROR = {
  budget_hours: m.projects_invalid_budget_hours,
  budget_amount: m.projects_invalid_budget_amount,
  hourly_rate: m.projects_invalid_hourly_rate
};

/**
 * A project form's fields as `projectValues` reads them and `projectBody`
 * takes them. A key the form did not render is absent.
 */
export type ProjectValues = {
  name?: string;
  account?: string;
  deal?: string;
  status?: string;
  billing_type?: string;
  currency?: string;
  budget_hours?: string;
  budget_amount?: string;
  hourly_rate?: string;
  retainer_fee?: string;
  retainer_hours?: string;
  retainer_rollover?: boolean;
  retainer_overage_rate?: string;
  retainer_carried_hours?: string;
  start_date?: string;
  due_date?: string;
  description?: string;
  assigned_to?: string[];
  rates?: { profile: string; hourly_rate: string }[];
  custom_fields?: Record<string, string | boolean | null>;
};

/**
 * What a project form shows: a refused save's `ProjectValues`, or the stored
 * record, whose money and hours the read gives as numbers.
 */
export type ProjectFormValues = Omit<
  ProjectValues,
  | 'budget_hours'
  | 'budget_amount'
  | 'hourly_rate'
  | 'rates'
  | 'retainer_fee'
  | 'retainer_hours'
  | 'retainer_overage_rate'
  | 'retainer_carried_hours'
> & {
  retainer_fee?: string | number | null;
  retainer_hours?: string | number | null;
  retainer_overage_rate?: string | number | null;
  retainer_carried_hours?: string | number | null;
  budget_hours?: string | number | null;
  budget_amount?: string | number | null;
  hourly_rate?: string | number | null;
  rates?: { profile: string; hourly_rate: string | number | null }[];
};

/** The create or PATCH body `projectBody` builds. */
type ProjectBody = FormBody<components['schemas']['ProjectBodyRequest']>;

/**
 * The fields a project form submitted, read off its FormData. Only what the
 * form rendered is read: `assigned__rendered` and `rates__rendered` mark the
 * two lists, so a form that could not load its people sends no list rather
 * than an empty one that would clear them.
 */
export function projectValues(form: {
  get(k: string): FormDataEntryValue | null;
  getAll(k: string): FormDataEntryValue[];
  has(k: string): boolean;
}): ProjectValues {
  const values: ProjectValues = {};
  const scalars = [
    'name',
    'account',
    'deal',
    'status',
    'billing_type',
    'currency',
    'budget_hours',
    'budget_amount',
    'hourly_rate',
    'retainer_fee',
    'retainer_hours',
    'retainer_overage_rate',
    'retainer_carried_hours',
    'start_date',
    'due_date',
    'description'
  ] as const;
  for (const key of scalars) {
    if (form.has(key)) values[key] = String(form.get(key) ?? '').trim();
  }
  // Carried hours are only the admin's to change; an untouched figure is
  // stale once a month has been billed, so it is not sent back.
  if (form.has('retainer_carried_hours__loaded')) {
    const loaded = Number(String(form.get('retainer_carried_hours__loaded') ?? '').trim() || 0);
    const typed = Number(values.retainer_carried_hours?.trim() || 0);
    if (loaded === typed) delete values.retainer_carried_hours;
  }
  // An unchecked box posts nothing, so the marker is what makes false explicit.
  if (form.has('retainer__rendered')) {
    values.retainer_rollover = form.get('retainer_rollover') === 'on';
  }
  if (form.has('assigned__rendered')) {
    values.assigned_to = form
      .getAll('assigned_to')
      .map((v) => String(v))
      .filter(Boolean);
  }
  if (form.has('rates__rendered')) {
    const people = form.getAll('rate_profile').map((v) => String(v));
    const amounts = form.getAll('rate_amount').map((v) => String(v));
    values.rates = people.map((profile, i) => ({ profile, hourly_rate: amounts[i] ?? '' }));
  }
  return values;
}

/**
 * Whether the form shows Status as text and posts none: on a retainer the API
 * leaves status to admins, so a member's choice would be silently dropped.
 */
export function statusLocked(
  edit: boolean,
  isAdmin: boolean,
  billingType: string | null | undefined
): boolean {
  return edit && !isAdmin && billingType === 'retainer';
}

/**
 * The create or PATCH body for a project, and what is wrong with it.
 *
 * A key absent from `values` stays absent, so a PATCH leaves that field
 * alone; blank optional fields are sent as null. A rate row with no person is
 * dropped as an unused row; one with a person and no valid rate is an error.
 */
export function projectBody(values: ProjectValues): { body: ProjectBody; errors: string[] } {
  const body: ProjectBody = {};
  const errors: string[] = [];

  if ('name' in values) {
    body.name = String(values.name ?? '').trim();
    if (!body.name) errors.push(m.projects_give_the_project_a_name());
  }
  if ('account' in values) {
    body.account = values.account || null;
    if (!body.account) errors.push(m.projects_pick_the_account_this_project_is_for());
  }
  if ('deal' in values) body.deal = values.deal || null;
  if ('status' in values && values.status) body.status = values.status;
  if ('billing_type' in values && values.billing_type) body.billing_type = values.billing_type;
  if ('currency' in values && values.currency) body.currency = values.currency;

  for (const key of ['budget_hours', 'budget_amount', 'hourly_rate'] as const) {
    if (!(key in values)) continue;
    const parsed = decimalOrNull(values[key]);
    if (parsed === undefined) errors.push(DECIMAL_ERROR[key]());
    else body[key] = parsed;
  }
  for (const key of ['start_date', 'due_date'] as const) {
    if (key in values) body[key] = isoDateOrNull(values[key]);
  }
  appendRetainer(values, body, errors);
  const start = isoDateOrNull(values.start_date);
  const due = isoDateOrNull(values.due_date);
  if (start && due && due < start) {
    errors.push(m.projects_the_due_date_cannot_be_before_the_start_date());
  }
  if ('description' in values) body.description = String(values.description ?? '');
  if ('assigned_to' in values) body.assigned_to = [...new Set(values.assigned_to ?? [])];

  if ('rates' in values) {
    const rates: { profile: string; hourly_rate: string }[] = [];
    const seen = new Set();
    for (const row of values.rates ?? []) {
      if (!row?.profile) continue;
      const rate = decimalOrNull(row.hourly_rate);
      if (!rate) {
        errors.push(m.projects_each_person_on_the_rates_list_needs_a_rate_of_0_or_more());
        continue;
      }
      if (seen.has(row.profile)) {
        errors.push(m.projects_a_person_can_have_only_one_rate_on_a_project());
        continue;
      }
      seen.add(row.profile);
      rates.push({ profile: row.profile, hourly_rate: rate });
    }
    body.rates = rates;
  }
  if (values.custom_fields) body.custom_fields = values.custom_fields;
  return { body, errors: [...new Set(errors)] };
}

/**
 * The retainer fields of a body. The checks run only while the billing type
 * being sent is `retainer`; other keys sent are passed on as typed.
 */
function appendRetainer(values: ProjectValues, body: ProjectBody, errors: string[]) {
  const isRetainer = values.billing_type === 'retainer';
  const parsed = (raw: string | undefined, error: () => string) => {
    const n = decimalOrNull(raw);
    if (n === undefined) errors.push(error());
    return n ?? null;
  };
  let fee: string | null = null;
  let hours: string | null = null;
  let overage: string | null = null;
  if ('retainer_fee' in values) {
    fee = parsed(values.retainer_fee, m.projects_invalid_retainer_fee);
    if (isRetainer && !(Number(fee) >= 0.01)) errors.push(m.projects_set_the_monthly_fee());
    body.retainer_fee = fee;
  }
  if ('retainer_hours' in values) {
    hours = parsed(values.retainer_hours, m.projects_invalid_retainer_hours);
    body.retainer_hours = hours;
  }
  if ('retainer_overage_rate' in values) {
    overage = parsed(values.retainer_overage_rate, m.projects_invalid_retainer_overage_rate);
    body.retainer_overage_rate = overage;
  }
  if (isRetainer && hours !== null && overage === null) {
    errors.push(m.projects_set_the_rate_for_hours_over_the_allowance());
  }
  if ('retainer_carried_hours' in values) {
    body.retainer_carried_hours =
      parsed(values.retainer_carried_hours, m.projects_invalid_retainer_carried_hours) ??
      (0).toFixed(2);
  }
  if ('retainer_rollover' in values) body.retainer_rollover = values.retainer_rollover === true;
}

/** An id, or the `{ id, name }` a read expands it to. */
type RefOrId = string | { id?: string | null; name?: string | null } | null | undefined;

/**
 * The new-project form's values from a `from-deal` draft. Unknown or missing
 * keys fall back to the form's defaults.
 */
export function draftValues(
  draft:
    | {
        name?: string | null;
        account?: RefOrId;
        deal?: RefOrId;
        currency?: string | null;
        assigned_to?: RefOrId[] | null;
        billing_type?: string | null;
        budget_amount?: string | null;
      }
    | false
    | null
    | undefined
): {
  name?: string;
  account?: string;
  deal?: string;
  currency?: string;
  assigned_to?: string[];
  billing_type?: string;
  budget_amount?: string;
} {
  if (!draft || typeof draft !== 'object') return {};
  const id = (v: RefOrId) => (v && typeof v === 'object' ? (v.id ?? '') : (v ?? ''));
  return {
    name: draft.name ?? '',
    account: id(draft.account),
    deal: id(draft.deal),
    currency: draft.currency ?? '',
    assigned_to: Array.isArray(draft.assigned_to) ? draft.assigned_to.map(id).filter(Boolean) : [],
    billing_type:
      draft.billing_type && BILLING_TYPES.includes(draft.billing_type) ? draft.billing_type : '',
    budget_amount: draft.budget_amount ?? ''
  };
}

/**
 * The body for `invoice-amount/`: exactly one of an amount or a percentage
 * of the fee, and an optional line description.
 *
 * @param budgetAmount the project's fee, for a percentage
 */
export function invoiceAmountBody(
  { mode, value, description }: { mode?: string; value?: string; description?: string },
  budgetAmount: number | null
): { body?: components['schemas']['InvoiceAmountRequest']; error?: string } {
  const n = Number(String(value ?? '').trim());
  const body: components['schemas']['InvoiceAmountRequest'] = {};
  if (mode === 'percent') {
    if (budgetAmount === null || !(budgetAmount > 0)) {
      return {
        error: m.projects_invoice_percentage_needs_budget()
      };
    }
    if (!Number.isFinite(n) || n <= 0 || n > 100) {
      return { error: m.projects_the_percentage_must_be_more_than_0_and_at_most_100() };
    }
    body.percent = String(Math.round(n * 100) / 100);
  } else if (mode === 'amount') {
    if (!Number.isFinite(n) || n <= 0)
      return { error: m.projects_the_amount_must_be_more_than_0() };
    body.amount = n.toFixed(2);
  } else {
    return { error: m.projects_choose_an_amount_or_a_percentage_of_the_fee() };
  }
  const text = String(description ?? '').trim();
  if (text) body.description = text;
  return { body };
}

/**
 * The project a task hangs off, as the task pages link to it. The read gives
 * an id, or `{ id, name }` where a list expands it.
 */
export function taskProject(value: unknown): { id: string; name: string } | null {
  if (!value) return null;
  if (typeof value === 'string') return { id: value, name: '' };
  const v = value as { id?: unknown; name?: unknown };
  if (typeof value === 'object' && typeof v.id === 'string') {
    return { id: v.id, name: typeof v.name === 'string' ? v.name : '' };
  }
  return null;
}

/**
 * The Bill time line for entries that will bill at 0 for want of a rate, or
 * '' when every entry has one.
 */
export function unratedText(unrated: number | null | undefined): string {
  const n = Number(unrated) || 0;
  if (n <= 0) return '';
  if (n === 1) return m.projects_1_entry_has_no_rate_and_will_be_billed_at_0();
  return m.projects_unrated_entries({ count: n });
}

/**
 * Where the Bill time form posts: the `billTime` action, with the panel's own
 * query kept, so a refusal without JavaScript reopens the panel showing why.
 *
 * @param upTo YYYY-MM-DD
 */
export function billActionUrl(upTo: string): string {
  const query = new URLSearchParams({ bill: '1' });
  const date = isoDateOrNull(upTo);
  if (date) query.set('up_to', date);
  return `?${query}&/billTime`;
}

/**
 * A project picker's options with the one already chosen kept, first, when it
 * is not among those listed (the picker lists the first 200), so a form
 * neither clears it nor asks for it again.
 */
export function projectOptions(
  choices: { id: string; name: string }[],
  current: { id: string; name: string } | null | undefined
): { id: string; name: string }[] {
  return [...missingOptions(choices, current ? [current] : []), ...choices];
}

/**
 * Whether time on a project starts out billable: yes unless the project is
 * non-billable, where the API keeps every entry non-billable.
 */
export function defaultBillable(billingType: string | null | undefined): boolean {
  return billingType !== 'non_billable';
}

/** Format the billing month in UTC so the viewer's time zone cannot shift it. */
export function monthLabel(value: unknown): string {
  const match = typeof value === 'string' ? value.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/) : null;
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return '';
  return new Intl.DateTimeFormat(getLocale(), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${match[1]}-${match[2]}-01T00:00:00Z`));
}

/** Hours as a plain number for a sentence: "12", "12.5", "0.25". */
function hoursFigure(hours: unknown): string {
  const n = Number(hours);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '0';
}

/** What the API's `retainer_usage` holds, numbers already read. */
export type RetainerUsage = {
  month: string;
  used_hours: number;
  available_hours: number | null;
  overage_hours: number;
  billable_now: boolean;
};

/**
 * The Retainer panel's sentences. A line is null when it has nothing to say;
 * `usage` is null until the API sends a month to describe.
 */
export function retainerPanel(p: {
  retainer_fee: number | null;
  retainer_overage_rate: number | null;
  retainer_carried_hours: number | null;
  retainer_last_month: string | null;
  currency: string;
  usage: RetainerUsage | null;
}): {
  fee: string;
  usage: string | null;
  overage: string | null;
  carried: string | null;
  ended: string | null;
} {
  const u = p.usage;
  const month = monthLabel(u?.month);
  let usage: string | null = null;
  if (u && month) {
    usage =
      u.available_hours === null
        ? hoursFigure(u.used_hours) === '1'
          ? m.projects_retainer_hour_in_month({ month })
          : m.projects_retainer_hours_used_in_month({ count: hoursFigure(u.used_hours), month })
        : m.projects_retainer_usage({
            used: hoursFigure(u.used_hours),
            available: hoursFigure(u.available_hours),
            month
          });
  }
  let overage: string | null = null;
  if (u && u.overage_hours > 0) {
    const count = hoursFigure(u.overage_hours);
    if (p.retainer_overage_rate === null) {
      overage =
        count === '1' ? m.projects_retainer_hour_over() : m.projects_retainer_hours_over({ count });
    } else {
      const amount = money(
        Math.round(u.overage_hours * p.retainer_overage_rate * 100) / 100,
        p.currency
      );
      overage =
        count === '1'
          ? m.projects_retainer_hour_over_cost({ amount })
          : m.projects_retainer_hours_over_cost({ count, amount });
    }
  }
  const carriedHours = p.retainer_carried_hours ?? 0;
  const ended = monthLabel(p.retainer_last_month);
  return {
    fee:
      p.retainer_fee === null
        ? m.projects_no_monthly_fee_set()
        : m.projects_retainer_monthly_fee({ fee: money(p.retainer_fee, p.currency) }),
    usage,
    overage,
    carried:
      carriedHours > 0
        ? hoursFigure(carriedHours) === '1'
          ? m.projects_retainer_hour_carried()
          : m.projects_retainer_hours_carried({ count: hoursFigure(carriedHours) })
        : null,
    ended: ended ? m.projects_retainer_ended({ month: ended }) : null
  };
}

/**
 * The sentence for a `project.retainer_invoice` notification, or null for
 * data of the wrong shape (the row then keeps its generic copy).
 */
export function retainerInvoiceNotificationText(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const { project, month, invoice_number } = data as Record<string, unknown>;
  const label = monthLabel(month);
  if (typeof project !== 'string' || !project.trim()) return null;
  if (typeof invoice_number !== 'string' || !invoice_number.trim() || !label) return null;
  return m.projects_retainer_invoice_notification({
    number: invoice_number,
    month: label,
    project
  });
}
