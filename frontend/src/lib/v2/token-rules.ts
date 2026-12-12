import { m } from '#lib/paraglide/messages.js';
/**
 * What an oversight row says about one token, and what the create form sends.
 *
 * Its own module rather than inline in `+page.svelte` and `+page.server.ts`,
 * because the harness cannot import a `.svelte` file and every rule here has a
 * right answer that lives in the backend: `OrgAccessTokenListView` for the
 * staleness rule, `common/scopes.py` for the grammar, and
 * `PersonalAccessTokenCreateSerializer` for what a create body may carry. The
 * routing, escalation and business-hours routes do the same with `rotation.js`,
 * `outcome.js` and `week.js`.
 *
 * `mobile/lib/data/models/access_token.dart` carries the same rules.
 *
 * In `#lib` rather than beside one route because two pages now ask these
 * questions: the admin oversight list under /settings/api-tokens, and the
 * self-service list under /profile/tokens. Every function here is pure, so it
 * is safe on either side of the network.
 */

import { daysSince } from '#lib/v2/format.js';

/**
 * A token row of either list: the org oversight one carries `owner`, and the
 * self list has `is_live` derived in `listMyTokens`.
 */
type TokenRow = {
  last_used_at?: string | null;
  created_at?: string | null;
  revoked_at?: string | null;
  is_live?: boolean;
  scopes?: string[];
  owner?: { name?: string | null } | null;
};

/**
 * When this token last did anything, falling back to when it was issued.
 *
 * **`last_used_at` being null does not mean "long ago".** It is null both for a
 * token issued three years ago and for one issued a minute ago, and the
 * "Unused 90+ days" figure used to count on null alone, so creating a token
 * through this page put the token you had just made into that count on the very
 * next reload. `OrgAccessTokenListView` now measures the same fallback, and this
 * is the row-level half of it: the card and the row have to agree about which
 * rows they are counting.
 */
export function lastActivityAt(token: {
  last_used_at?: string | null;
  created_at?: string | null;
}): string | null {
  return token?.last_used_at ?? token?.created_at ?? null;
}

/**
 * The clay line under "Last used", or null when there is nothing to say.
 *
 * Only for a live token: a revoked or expired one is already not a credential,
 * and flagging it as neglected as well would bury the rows worth acting on.
 */
export function staleness(
  token: TokenRow | null | undefined,
  now: Date = new Date()
): string | null {
  if (!token?.is_live) return null;
  const days = daysSince(lastActivityAt(token), now);
  if (days === null || days <= 90) return null;
  return token.last_used_at
    ? m.token_rules_unused_for_days({ days })
    : m.token_rules_never_used_issued_days_ago({ days });
}

/**
 * Revoked and expired are different reasons for the same outcome, so they read
 * differently and tone the same. Neither is a live credential.
 */
export function tokenStatus(token: TokenRow | null | undefined): {
  label: string;
  tone: 'ink' | 'slate' | 'clay' | 'rust' | 'moss';
} {
  if (token?.revoked_at) return { label: m.token_rules_revoked(), tone: 'slate' };
  if (!token?.is_live) return { label: m.enum_estimate_status_expired(), tone: 'slate' };
  return { label: m.token_rules_live(), tone: 'moss' };
}

/**
 * What this token may do, in the words the table uses.
 *
 * An empty scope list means unrestricted (see the `common.scopes` docstring for
 * why), which is what every token issued before enforcement carries, so those
 * rows say what they really are rather than being drawn as limited.
 *
 * `ownerLabel` exists because the self-service list has no `owner` block on
 * its rows (the endpoint is already scoped to you), and "Everything its owner
 * can" is a strange thing to read on a page about your own tokens.
 */
export function scopeSummary(
  token: TokenRow | null | undefined,
  options: { ownerLabel?: string } = {}
): string {
  const scopes = token?.scopes ?? [];
  if (scopes.length === 0) {
    if (options.ownerLabel) return m.token_rules_everything_can({ owner: options.ownerLabel });
    const first = (token?.owner?.name ?? '').split(' ')[0];
    return first
      ? m.token_rules_everything_can({ owner: first })
      : m.token_rules_everything_its_owner_can();
  }
  if (scopes.every((s) => s.endsWith(':read'))) return m.user_profile_read_only();
  return scopes.join(', ');
}

/**
 * The coarse expiry choices the form offers, in the order it offers them.
 *
 * Coarse on purpose: a date picker is more precision than a token expiry needs,
 * and "never" is a named option rather than an empty field so the riskiest
 * choice is a deliberate one.
 */
export const EXPIRY_CHOICES = [
  {
    value: '90',
    get label() {
      return m.user_profile_token_expiry_90_days();
    },
    days: 90
  },
  {
    value: '30',
    get label() {
      return m.user_profile_token_expiry_30_days();
    },
    days: 30
  },
  {
    value: '365',
    get label() {
      return m.user_profile_token_expiry_year();
    },
    days: 365
  },
  {
    value: 'never',
    get label() {
      return m.crm_leads_never();
    },
    days: null
  }
];

/**
 * Turn a coarse expiry choice into an ISO datetime the API will accept, or null
 * for "never". Anything unrecognised is "never" rather than an error, matching
 * the serializer, which treats an absent `expires_at` the same way.
 */
export function expiryFromChoice(
  choice: string | undefined | null,
  now: Date = new Date()
): string | null {
  const days = EXPIRY_CHOICES.find((c) => c.value === choice)?.days ?? null;
  if (!days) return null;
  const d = new Date(now.getTime());
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

/**
 * Turn the access choice into the scope list the API enforces.
 *
 * The backend understands per-resource scopes (`leads:read`), but this form
 * deliberately offers only the two choices worth a radio button, because a
 * picker listing thirty resources is a worse question than "may it change
 * anything?". A caller who wants finer scopes creates the token through the API.
 */
export function scopesFromChoice(choice: string | undefined | null): string[] {
  return choice === 'read' ? ['*:read'] : [];
}
