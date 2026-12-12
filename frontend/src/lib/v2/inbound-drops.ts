import { m } from '#lib/paraglide/messages.js';
/**
 * What an inbound address refused, in the words the inbound email settings
 * page uses. `mobile/lib/data/models/mailbox.dart` says the same.
 */
import { count } from '#lib/v2/format.js';

/** The reasons the backend sends, in the order a row names them. */
const REASONS = {
  spam: m.inbound_email_dropped_spam,
  virus: m.inbound_email_dropped_virus,
  spoofed: m.inbound_email_dropped_spoofed,
  automatic: m.inbound_email_dropped_automatic,
  other: m.inbound_email_dropped_other
};

function positive(n: unknown) {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * "12 dropped in 30 days: 9 spam, 2 failed the sender check, 1 automatic
 * reply", or null when the address dropped nothing. A reason not in the list
 * above is left out of the breakdown but still counted in the total.
 */
export function dropSummary(mailbox: {
  dropped_last_30d?: number;
  drops_last_30d?: Record<string, number>;
}): string | null {
  const total = positive(mailbox?.dropped_last_30d);
  if (!total) return null;
  const parts = [];
  for (const [key, label] of Object.entries(REASONS)) {
    const n = positive(mailbox?.drops_last_30d?.[key]);
    if (n) parts.push(label({ count: count(n) }));
  }
  const head = m.inbound_email_dropped_total({ count: count(total) });
  return parts.length ? m.error_field({ field: head, text: parts.join(', ') }) : head;
}

/** The warning for an address that has taken its daily limit, or null. */
export function limitNotice(
  limitReached: boolean | undefined,
  dailyLimit: number | null | undefined
): string | null {
  if (limitReached !== true) return null;
  const limit = positive(dailyLimit);
  return limit
    ? m.inbound_email_limit_notice_count({ count: count(limit) })
    : m.inbound_email_limit_notice();
}

/**
 * What every address refuses, for the page's explanation. Null when the API
 * sends no `daily_limit`: an API that old filters none of this, so the
 * sentence would be false.
 */
export function dropPolicy(dailyLimit: number | null | undefined): string | null {
  const n = positive(dailyLimit);
  if (!n) return null;
  // The 20 is `cases.inbound.limits.SENDER_HOURLY_LIMIT`, which the API does not send.
  return m.inbound_email_drop_policy({ count: count(n) });
}
