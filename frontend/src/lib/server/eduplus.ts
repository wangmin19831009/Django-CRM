import { redirect, type RequestEvent } from '@sveltejs/kit';
import * as env from '$app/env/private';
import { apiStatus } from '#lib/api-errors.js';
import { apiRequest } from '#lib/api-helpers.js';
import { relayHeaders } from '#lib/server/relay.js';
import { readableError } from '#lib/server/v2/form-errors.js';

import type { components } from '#lib/api-schema.js';

type Schemas = components['schemas'];
type StartRequest = Schemas['EduplusStartRequest'];
type StartResponse = Schemas['EduplusAuthorization'];
type CallbackRequest = Schemas['EduplusCallbackRequest'];
type SessionResponse = Schemas['EduplusLogin'];

type LoginEvent = Pick<RequestEvent, 'cookies' | 'request' | 'getClientAddress' | 'locals'>;
type SignInError = { status: number; error: string };

const TICKET = 'eduplus_login_ticket';
const DAY = 60 * 60 * 24;
const ACCESS_DENIED = 'You do not have access to this CRM. Ask your CRM administrator.';
const RETRY = 'Could not sign in with EduPlus. Go back to sign in and try again.';

export const eduplusEnabled = () => env.EDUPLUS_ENABLED?.toLowerCase() === 'true';

function loginError(status: number, message: string): SignInError {
  // The API and identity provider may include private details in their errors.
  return { status, error: readableError(undefined, message) };
}

function ticketOptions() {
  return {
    path: '/login/eduplus/callback',
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const
  };
}

function postOptions(event: LoginEvent) {
  return { headers: relayHeaders(event), logErrors: false };
}

export async function startEduPlus(tenantCode: string, event: LoginEvent): Promise<SignInError> {
  if (event.locals.user) redirect(303, '/');
  if (!tenantCode) return loginError(400, 'Enter your school or organization code.');

  let response: StartResponse;
  try {
    response = await apiRequest(
      '/auth/eduplus/start/',
      {
        method: 'POST',
        ...postOptions(event),
        body: { tenant_code: tenantCode } satisfies StartRequest
      },
      {}
    );
  } catch (error) {
    const status = apiStatus(error);
    return status === 403 || status === 404
      ? loginError(
          status,
          'Could not sign in with that code. Check it or ask your CRM administrator.'
        )
      : loginError(502, 'EduPlus sign-in is unavailable. Try again in a moment.');
  }

  event.cookies.set(TICKET, response.login_ticket, { ...ticketOptions(), maxAge: 10 * 60 });
  redirect(303, response.authorize_url, { external: true });
}

function signInFailure(error: unknown): SignInError {
  return apiStatus(error) === 403 ? loginError(403, ACCESS_DENIED) : loginError(400, RETRY);
}

function sessionOptions(maxAge: number) {
  return {
    path: '/',
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge
  };
}

export function setEduPlusOrgCookie(cookies: LoginEvent['cookies'], orgId: string) {
  cookies.set('org', orgId, { ...sessionOptions(365 * DAY), sameSite: 'strict' });
}

function finishSignIn(cookies: LoginEvent['cookies'], response: SessionResponse): never {
  cookies.set('jwt_access', response.access_token, sessionOptions(DAY));
  cookies.set('jwt_refresh', response.refresh_token, sessionOptions(365 * DAY));
  setEduPlusOrgCookie(cookies, response.org.id);
  redirect(303, '/');
}

export async function completeEduPlus(
  query: URLSearchParams,
  event: LoginEvent
): Promise<SignInError> {
  const ticket = event.cookies.get(TICKET);
  if (ticket) event.cookies.delete(TICKET, ticketOptions());
  if (event.locals.user) redirect(303, '/');
  if (query.has('error')) return loginError(400, RETRY);
  if (!ticket) return loginError(400, 'Your sign-in session has expired. Sign in again.');

  const code = query.get('code');
  const state = query.get('state');
  if (!code || !state) return loginError(400, 'This sign-in link is incomplete. Sign in again.');

  let response: SessionResponse;
  try {
    response = await apiRequest(
      '/auth/eduplus/callback/',
      {
        method: 'POST',
        ...postOptions(event),
        body: { code, state, login_ticket: ticket } satisfies CallbackRequest
      },
      {}
    );
  } catch (error) {
    return signInFailure(error);
  }
  finishSignIn(event.cookies, response);
}
