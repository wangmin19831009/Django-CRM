import { redirect } from '@sveltejs/kit';
import { eduplusEnabled, startEduPlus } from '#lib/server/eduplus.js';
import type { PageServerLoad } from './$types';

// Keep client telemetry off the error page while the entry URL is still visible.
export const csr = false;

export const load: PageServerLoad = async (event) => {
  if (!eduplusEnabled()) redirect(303, '/login');

  event.setHeaders({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  return startEduPlus(event.params.tenant_code, event);
};
