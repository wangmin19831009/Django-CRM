import { m } from '#lib/paraglide/messages.js';
/**
 * Public Invoice Portal Page
 *
 * Public view for clients to see their invoice via token.
 * No authentication required.
 */

import { error } from '@sveltejs/kit';
import { apiStatus } from '#lib/api-errors.js';
import * as env from '$app/env/public';
import type { PageServerLoad } from './$types';
import type { components } from '#lib/api-schema.js';

// The Django API, reached server-to-server. Absolute (not a relative `/api/...`
// that only resolves behind a production reverse proxy) so the anonymous portal
// works the same in dev and prod. The CSAT loader takes the same approach.
const API_BASE_URL = `${env.PUBLIC_DJANGO_API_URL}/api`;

type Schemas = components['schemas'];

export const load: PageServerLoad = async ({ params, fetch }) => {
  const { token } = params;

  if (!token) {
    throw error(400, m.portal_invoice_invoice_token_is_required());
  }

  try {
    // Fetch invoice from public API (no auth)
    const response = await fetch(`${API_BASE_URL}/public/invoice/${token}/`);

    if (!response.ok) {
      if (response.status === 404) {
        throw error(404, m.portal_invoice_invoice_not_found_or_link_has_expired());
      }
      throw error(response.status, m.portal_invoice_failed_to_load_invoice());
    }

    // The v2 portal renders the Django shape directly (snake_case, template
    // nested), so pass it through rather than re-mapping to camelCase.
    const invoice = (await response.json()) as Schemas['PublicInvoice'];

    return { invoice, token };
  } catch (err) {
    if (apiStatus(err)) throw err;
    console.error('Error loading public invoice:', err);
    throw error(500, m.portal_invoice_failed_to_load_invoice());
  }
};
