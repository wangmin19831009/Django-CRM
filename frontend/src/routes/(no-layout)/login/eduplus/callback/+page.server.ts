import { redirect } from '@sveltejs/kit';
import { completeEduPlus, eduplusEnabled } from '#lib/server/eduplus.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  if (!eduplusEnabled()) redirect(303, '/login');

  event.setHeaders({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  return completeEduPlus(event.url.searchParams, event);
};
