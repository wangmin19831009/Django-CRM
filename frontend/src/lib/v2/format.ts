/** Formatting helpers for v2. Every number rendered goes through one of these. */

import { getLocale } from '#lib/paraglide/runtime.js';
import { m } from '#lib/paraglide/messages.js';
import { todayIn, addDays } from '#lib/v2/dates.js';

// English keeps the app's day-first dates.
function dateLocale() {
  const locale = getLocale();
  return locale === 'en' ? 'en-GB' : locale;
}

type IsoInput = string | Date | null | undefined;

export function money(n: number | string | null | undefined, currency = 'USD') {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return '—';
  return new Intl.NumberFormat(getLocale(), {
    style: 'currency',
    currency,
    maximumFractionDigits: v % 1 === 0 ? 0 : 2
  }).format(v);
}

/**
 * One amount per currency, never added together: there are no exchange rates.
 * Empty string for an empty list, so the caller picks its own placeholder.
 */
export function moneyEach(list: { currency: string; amount: number }[] | null | undefined) {
  return (list ?? []).map((m) => money(m.amount, m.currency)).join(' · ');
}

/**
 * Rows that each carry a currency, added up per currency in the shape
 * `moneyEach` prints: ordered by code, zeros dropped. Only for figures a page
 * derives from rows it holds; totals the API computes arrive already split.
 */
export function sumByCurrency(
  rows: Array<{ [key: string]: unknown }>,
  field: string = 'amount'
): { currency: string; amount: number }[] {
  const totals: Record<string, number> = {};
  for (const row of rows) {
    const currency = String(row.currency);
    totals[currency] = (totals[currency] ?? 0) + ((row[field] ?? 0) as number);
  }
  return Object.keys(totals)
    .sort()
    .filter((currency) => totals[currency] !== 0)
    .map((currency) => ({ currency, amount: totals[currency] }));
}

export function count(n: number | string | null | undefined) {
  const v = Number(n ?? 0);
  return Number.isFinite(v) ? v.toLocaleString(getLocale()) : '—';
}

// CRM rates are percentage points: 12.5 means 12.5%.
export function percent(points: number | string | null | undefined) {
  const n = Number(points ?? 0);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 6 }).format(
    n / 100
  );
}

export function initials(name: string | null | undefined) {
  return String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/**
 * ISO string → Date, or null when there is nothing to render.
 *
 * A date-only string ("2026-08-07") names a calendar day, not an instant, and
 * `new Date()` reads it as UTC midnight. A browser west of UTC then prints
 * that as the day before: a due date set for Friday reads as Thursday, and a
 * chart bucket the API labelled Friday sits under the wrong label. Appending a
 * time is what makes it parse as local midnight instead. Anything that carries
 * a time of day is a real instant and is left exactly as it was.
 */
function parseIso(value: IsoInput) {
  if (!value) return null;
  const d =
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T00:00:00`)
      : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * ISO date → "8 Aug", or "8 Aug 2023" when it is not this year, otherwise a
 * deal closed three years ago reads as if it closed last week.
 * Returns an em dash for null so table cells never collapse.
 */
export function shortDate(iso: IsoInput, now = new Date()) {
  const d = parseIso(iso);
  if (!d) return '—';
  const sameYear = d.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(dateLocale(), {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' })
  }).format(d);
}

/** ISO date → "8 August 2026". */
export function longDate(iso: IsoInput) {
  const d = parseIso(iso);
  if (!d) return '—';
  return new Intl.DateTimeFormat(dateLocale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(d);
}

/** Whole days between an ISO date and today. Negative = in the future. */
export function daysSince(iso: IsoInput, now = new Date()) {
  const d = parseIso(iso);
  if (!d) return null;
  return Math.floor((now.getTime() - d.getTime()) / 86400000);
}

/** "12 days ago" / "today" / "in 4 days", for a person, not a machine. */
export function relativeDays(iso: IsoInput, now = new Date()) {
  const n = daysSince(iso, now);
  if (n === null) return '—';
  return new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' }).format(-n, 'day');
}

/**
 * "just now" / "18 minutes ago" / "3 hours ago", then whole days.
 *
 * `relativeDays` is right for records, a lead touched at 09:00 and one
 * touched at 17:00 are both "today" and the difference does not change what
 * you do. A feed is the opposite: a mention from five minutes ago and one from
 * twenty hours ago are different events, and collapsing both to "today" is how
 * you end up re-reading the whole list to find what is new.
 */
export function relativeTime(iso: IsoInput, now = new Date()) {
  const d = parseIso(iso);
  if (!d) return '—';
  const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
  if (mins < 0) return relativeDays(iso, now);
  if (mins < 1) return m.format_just_now();
  const relative = new Intl.RelativeTimeFormat(getLocale());
  if (mins < 60) return relative.format(-mins, 'minute');
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return relative.format(-hrs, 'hour');
  return relativeDays(iso, now);
}

function compactUnit(n: number, unit: 'minute' | 'hour' | 'day') {
  return new Intl.NumberFormat(getLocale(), { style: 'unit', unit, unitDisplay: 'narrow' }).format(
    n
  );
}

/**
 * A duration in minutes as "1h 48m".
 *
 * Logged time is read in hours: "108m" makes the reader do the division, and
 * two of them on the same screen makes them do it twice. Minutes below the
 * hour keep their own suffix so a short entry does not render as "0h 12m".
 */
export function hoursMinutes(mins: number | string | null | undefined) {
  const v = Number(mins ?? 0);
  const minsTotal = Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
  const h = Math.floor(minsTotal / 60);
  const minutes = compactUnit(minsTotal % 60, 'minute');
  return h ? `${compactUnit(h, 'hour')} ${minutes}` : minutes;
}

/** Compact age for a table cell: "12d", "3h". */
export function shortAge(iso: IsoInput, now = new Date()) {
  const d = parseIso(iso);
  if (!d) return '—';
  const mins = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 60000));
  if (mins < 60) return compactUnit(mins, 'minute');
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return compactUnit(hrs, 'hour');
  return compactUnit(Math.floor(hrs / 24), 'day');
}

/**
 * A run's instant in the org's timezone, 24-hour: "Today 10:42",
 * "Yesterday 18:03", "21 Oct 18:03", "21 Oct 2025 18:03".
 */
export function runTime(iso: string | null | undefined, timeZone: string, now: Date = new Date()) {
  const d = parseIso(iso);
  if (!d) return shortDate(null);
  let zone = timeZone;
  const locale = dateLocale();
  try {
    new Intl.DateTimeFormat(locale, { timeZone });
  } catch {
    zone = 'UTC';
  }
  const at = todayIn(zone, d);
  const today = todayIn(zone, now);
  const clock = new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit'
  }).format(d);
  const day =
    at === today
      ? m.format_today()
      : at === addDays(today, -1)
        ? m.format_yesterday()
        : new Intl.DateTimeFormat(locale, {
            timeZone: zone,
            month: 'short',
            day: 'numeric',
            ...(at.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' })
          }).format(d);
  // The compact English run log uses three-letter months, including Sep.
  return m.format_run_time({ day: locale === 'en-GB' ? day.replace('Sept', 'Sep') : day, clock });
}
