import { m } from '#lib/paraglide/messages.js';
import { fail } from '@sveltejs/kit';
import { listOrgTokens, createToken, revokeToken } from '#lib/server/v2/tokens.js';
import { readableError } from '#lib/server/v2/form-errors.js';
import { apiStatus } from '#lib/api-errors.js';
import { expiryFromChoice, scopesFromChoice } from '#lib/v2/token-rules.js';
import type { Actions, PageServerLoad } from './$types';

/**
 * API tokens (admin oversight).
 *
 * Server load, so the JWT cookie stays server-side and the raw token value.
 * Returned once on create, is handled here, never fetched from the browser.
 * The list is admin-only; a non-admin gets `forbidden` back, not a broken page.
 */
export const load: PageServerLoad = async ({ cookies }) => {
  return await listOrgTokens({ cookies });
};

export const actions: Actions = {
  /**
   * Create a token for the signed-in admin. The server owns the owner (from the
   * JWT) and returns the raw value once. The page shows it a single time and
   * it is unrecoverable after. We never log it.
   */
  create: async ({ cookies, request }) => {
    const form = await request.formData();
    const name = form.get('name')?.toString().trim();
    const expires_at = expiryFromChoice(form.get('expiry')?.toString());
    const scopes = scopesFromChoice(form.get('access')?.toString());
    if (!name)
      return fail(400, { create: { error: m.settings_api_tokens_give_the_token_a_name() } });

    try {
      const res = await createToken({ cookies }, { name, expires_at, scopes });
      // Shown once. `token` is the raw value; the list will only ever have the
      // prefix after this response is gone.
      return {
        created: {
          name: res.name ?? name,
          token_prefix: res.token_prefix,
          token: res.token,
          expires_at: res.expires_at ?? null
        }
      };
    } catch (err) {
      return fail(apiStatus(err) === 403 ? 403 : 400, {
        create: {
          error:
            apiStatus(err) === 403
              ? m.settings_api_tokens_create_forbidden()
              : readableError(err, m.settings_api_tokens_could_not_create_that_token())
        }
      });
    }
  },

  /** Revoke one token by id. Admin + org-scoped server-side. */
  revoke: async ({ cookies, request }) => {
    const form = await request.formData();
    const id = form.get('id')?.toString();
    if (!id) return fail(400, { error: m.settings_api_tokens_which_token() });
    try {
      await revokeToken({ cookies }, id);
    } catch (err) {
      return fail(apiStatus(err) === 403 ? 403 : 400, {
        error:
          apiStatus(err) === 403
            ? m.settings_api_tokens_only_an_admin_can_revoke_tokens()
            : readableError(err, m.settings_api_tokens_could_not_revoke_that_token())
      });
    }
    return { revoked: id };
  },

  /**
   * Revoke every live token on a deactivated owner in one go. The id list is
   * re-derived from the server, not read from the form. The page cannot ask us
   * to revoke an arbitrary set, only the orphaned rows the API itself reports.
   */
  revokeOrphaned: async ({ cookies }) => {
    let ids: string[] | undefined;
    try {
      const answer = await listOrgTokens({ cookies });
      ids = answer.forbidden ? undefined : answer.orphaned_ids;
    } catch (err) {
      return fail(apiStatus(err) === 403 ? 403 : 400, {
        error:
          apiStatus(err) === 403
            ? m.settings_api_tokens_only_an_admin_can_revoke_tokens()
            : readableError(err, m.settings_api_tokens_could_not_load_tokens_to_revoke())
      });
    }
    if (!ids?.length) return { revokedOrphaned: 0 };

    let done = 0;
    for (const id of ids) {
      try {
        await revokeToken({ cookies }, id);
        done += 1;
      } catch {
        // Best effort: one failure should not strand the rest. The reload
        // reflects whatever actually got revoked.
      }
    }
    return { revokedOrphaned: done };
  }
};
