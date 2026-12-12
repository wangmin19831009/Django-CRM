import { m } from '#lib/paraglide/messages.js';
/**
 * Public Estimate Portal Page
 *
 * Public view for clients to see their estimate via token.
 * No authentication required.
 */

import { error, fail } from '@sveltejs/kit';
import { apiStatus } from '#lib/api-errors.js';
import * as env from '$app/env/public';
import { relayHeaders } from '#lib/server/relay.js';
import type { Actions, PageServerLoad } from './$types';
import type { components } from '#lib/api-schema.js';

// The Django API, reached server-to-server. Absolute (not a relative `/api/...`
// that only resolves behind a production reverse proxy) so the anonymous portal
// works the same in dev and prod. The CSAT loader takes the same approach.
const API_BASE_URL = `${env.PUBLIC_DJANGO_API_URL}/api`;

type Schemas = components['schemas'];

export const load: PageServerLoad = async ({ params, fetch }) => {
  const { token } = params;

  if (!token) {
    throw error(400, m.portal_estimate_estimate_token_is_required());
  }

  try {
    // Fetch estimate from public API (no auth). The v2 portal renders the
    // Django shape directly (snake_case, template nested), so pass it through
    // rather than re-mapping to camelCase.
    const response = await fetch(`${API_BASE_URL}/public/estimate/${token}/`);

    if (!response.ok) {
      if (response.status === 404) {
        throw error(404, m.portal_estimate_estimate_not_found_or_link_has_expired());
      }
      throw error(response.status, m.portal_estimate_failed_to_load_estimate());
    }

    const estimate = (await response.json()) as Schemas['PublicEstimate'];

    return { estimate, token };
  } catch (err) {
    if (apiStatus(err)) throw err;
    console.error('Error loading public estimate:', err);
    throw error(500, m.portal_estimate_failed_to_load_estimate());
  }
};

export const actions: Actions = {
  accept: async ({ params, fetch, request, getClientAddress }) => {
    const { token } = params;

    // Accepting authorises the quote's price, so the server now requires the
    // acceptor to identify themselves. Collect their name and email, and pass
    // the user agent and the signed visitor address (`relayHeaders`) so the
    // acceptance record reflects the customer, not this SvelteKit server.
    const formData = await request.formData();
    const name = (formData.get('name') || '').toString().trim();
    const email = (formData.get('email') || '').toString().trim();

    if (!name || !email) {
      return fail(400, {
        error: m.portal_estimate_please_enter_your_name_and_email_to(),
        values: { name, email }
      });
    }

    try {
      const response = await fetch(`${API_BASE_URL}/public/estimate/${token}/accept/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': request.headers.get('user-agent') || '',
          ...relayHeaders({ getClientAddress, request })
        },
        body: JSON.stringify({ name, email })
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { message?: string };
        return fail(response.status, {
          error: data.message || m.portal_estimate_failed_to_accept_estimate(),
          values: { name, email }
        });
      }

      return { success: true, action: 'accepted' };
    } catch (err) {
      console.error('Error accepting estimate:', err);
      return fail(500, { error: m.portal_estimate_failed_to_accept_estimate() });
    }
  },

  decline: async ({ params, fetch }) => {
    const { token } = params;

    try {
      const response = await fetch(`${API_BASE_URL}/public/estimate/${token}/decline/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        const data = (await response.json()) as { message?: string };
        return fail(response.status, {
          error: data.message || m.portal_estimate_failed_to_decline_estimate()
        });
      }

      return { success: true, action: 'declined' };
    } catch (err) {
      console.error('Error declining estimate:', err);
      return fail(500, { error: m.portal_estimate_failed_to_decline_estimate() });
    }
  }
};
