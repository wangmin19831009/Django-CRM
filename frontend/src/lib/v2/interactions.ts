import { m } from '#lib/paraglide/messages.js';
import { localizedLabels } from '#lib/v2/labels.js';
/**
 * Interactions: calls, meetings, emails, WhatsApp and texts logged on a
 * record, plus the enquiries lead intake writes. Labels and formatting only,
 * safe in a component; the API calls are `#lib/server/v2/interactions.js`.
 */

/** What a person may log. `enquiry` is written by lead intake, never a form. */
export const LOGGABLE_KINDS = ['call', 'meeting', 'email', 'whatsapp', 'sms'];

export const KIND_LABEL = localizedLabels({
  call: m.activity_kind_call,
  meeting: m.activity_kind_meeting,
  email: m.activity_kind_email,
  whatsapp: m.activity_kind_whatsapp,
  sms: m.activity_kind_sms,
  enquiry: m.activity_kind_enquiry
});

export const CALL_OUTCOMES = ['connected', 'no_answer', 'voicemail', 'busy', 'wrong_number'];

export const OUTCOME_LABEL = localizedLabels({
  connected: m.activity_outcome_connected,
  no_answer: m.activity_outcome_no_answer,
  voicemail: m.activity_outcome_voicemail,
  busy: m.activity_outcome_busy,
  wrong_number: m.activity_outcome_wrong_number
});

const ENQUIRY_VIA = localizedLabels({
  webform: m.activity_via_webform,
  intake: m.activity_via_intake,
  email: m.activity_via_email
});

/**
 * The line a timeline shows for one interaction: "Outgoing call", "Email
 * received", "Enquiry via web form".
 */
export function interactionTitle({
  kind,
  direction,
  origin
}: {
  kind: string;
  direction?: string;
  origin?: string;
}) {
  const inbound = direction === 'inbound';
  if (kind === 'call') return inbound ? m.activity_incoming_call() : m.activity_outgoing_call();
  if (kind === 'meeting') return m.activity_meeting();
  if (kind === 'email') return inbound ? m.activity_email_received() : m.activity_email_sent();
  if (kind === 'whatsapp')
    return inbound ? m.activity_whats_app_received() : m.activity_whats_app_sent();
  if (kind === 'sms') return inbound ? m.activity_text_received() : m.activity_text_sent();
  if (kind === 'enquiry') {
    const via = origin && origin !== 'manual' ? (ENQUIRY_VIA[origin] ?? origin) : '';
    return via ? m.activity_enquiry_via({ via }) : m.activity_enquiry();
  }
  return m.activity_title();
}

/**
 * A span of time for a person: "under a minute", "14 min", "2 h 14 min",
 * "3 d 4 h". Empty for a value that is not a number; negative reads as zero.
 */
export function spanText(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return '';
  const s = Number(seconds);
  if (!Number.isFinite(s)) return '';
  const mins = Math.floor(Math.max(0, s) / 60);
  if (mins < 1) return m.activity_under_a_minute();
  if (mins < 60) return m.activity_minutes_short({ mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24)
    return mins % 60
      ? m.activity_hours_minutes({ hours, minutes: mins % 60 })
      : m.activity_hours_short({ hours });
  const days = Math.floor(hours / 24);
  return hours % 24
    ? m.activity_days_hours({ days, hours: hours % 24 })
    : m.activity_days_short({ days });
}

/** Seconds from `iso` to `now`, or null when `iso` is not a date. */
export function secondsSince(iso: string | null | undefined, now: Date = new Date()) {
  if (!iso) return null;
  const at = new Date(iso).getTime();
  return Number.isNaN(at) ? null : (now.getTime() - at) / 1000;
}

/** A call's length, "about 4 min" when the phone estimated it. */
export function durationText(seconds: number | null | undefined, estimated = false) {
  const text = spanText(seconds);
  return text && estimated ? m.activity_estimated({ text }) : text;
}

/**
 * A lead's response time, which the API defines as its first response minus
 * its creation, wall clock. Empty until it has one.
 */
export function responseTimeText(lead: {
  first_response_at?: string | null;
  created_at?: string | null;
}) {
  if (!lead.first_response_at || !lead.created_at) return '';
  const first = new Date(lead.first_response_at).getTime();
  const created = new Date(lead.created_at).getTime();
  if (Number.isNaN(first) || Number.isNaN(created)) return '';
  return spanText((first - created) / 1000);
}

/**
 * `https://wa.me/<digits>` for an E.164 number, or null when there is none.
 * The API fills `phone_e164` only for a number it could parse, so a raw
 * `phone` is never used here.
 */
export function whatsappHref(e164: string | null | undefined) {
  const raw = String(e164 ?? '').trim();
  return /^\+[1-9]\d{6,14}$/.test(raw) ? `https://wa.me/${raw.slice(1)}` : null;
}
