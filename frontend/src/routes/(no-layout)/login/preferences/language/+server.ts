import { error, redirect } from '@sveltejs/kit';
import { cookieName, isLocale } from '#lib/paraglide/runtime.js';
import { m } from '#lib/paraglide/messages.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, cookies, url }) => {
  const data = await request.formData().catch(() => error(400, m.common_invalid_language()));
  const locale = data.get('locale');
  if (!isLocale(locale)) error(400, m.common_invalid_language());

  const path = data.get('returnTo');
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//') ||
    /[\\\r\n\t]/.test(path)
  ) {
    error(400, m.common_invalid_page());
  }
  const target = new URL(path, url);
  if (target.origin !== url.origin || target.pathname.startsWith('//'))
    error(400, m.common_invalid_page());

  cookies.set(cookieName, locale, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: url.protocol === 'https:',
    maxAge: 365 * 24 * 60 * 60
  });
  redirect(303, target.pathname + target.search);
};
