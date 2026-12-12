import { m } from '#lib/paraglide/messages.js';
import { error } from '@sveltejs/kit';
import * as env from '$app/env/public';
import type { RequestHandler } from './$types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const GET: RequestHandler = async ({ cookies, params, fetch }) => {
  if (!UUID.test(params.id) || !UUID.test(params.messageId))
    error(404, m.support_help_attachment_not_found());
  const token = cookies.get('jwt_access');
  if (!token) error(401, m.support_help_sign_in_to_download_this_attachment());

  const response = await fetch(
    `${env.PUBLIC_DJANGO_API_URL}/api/support/messages/${params.messageId}/attachment/`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!response.ok || !response.body) {
    error(response.status === 404 ? 404 : 502, m.support_help_could_not_download_this_attachment());
  }

  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Content-Type': response.headers.get('content-type') ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff'
  });
  const disposition = response.headers.get('content-disposition');
  if (disposition) headers.set('Content-Disposition', disposition);
  return new Response(response.body, { headers });
};
