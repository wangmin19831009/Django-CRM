import { apiErrorBody, apiStatus } from '#lib/api-errors.js';
import { apiRequest } from '#lib/api-helpers.js';
import type { components } from '#lib/api-schema.js';
import { isOrgAccessCode } from '#lib/v2/org-access.js';
import { m } from '#lib/paraglide/messages.js';
import type { Cookies } from '@sveltejs/kit';

export function orgAccessCode(err: unknown) {
  const code = apiErrorBody(err)?.code;
  return apiStatus(err) === 403 && isOrgAccessCode(code) ? code : undefined;
}

export async function getOrgMemberships(event: { cookies: Cookies }) {
  const user: components['schemas']['UserDetail'] = await apiRequest(
    '/auth/me/',
    { quietErrors: true },
    event
  );
  return user.organizations;
}

export async function blockedOrgError(
  err: unknown,
  event: { cookies: Cookies; locals: App.Locals }
): Promise<App.Error | undefined> {
  const code = orgAccessCode(err);
  if (!code) return undefined;
  const hasOtherOrgs = await getOrgMemberships(event)
    .then((memberships) => memberships.some((org) => org.id !== event.locals.org?.id))
    .catch(() => false);
  return {
    status: 403,
    code,
    message: m.error_org_access_paused_description(),
    hasOtherOrgs
  };
}
