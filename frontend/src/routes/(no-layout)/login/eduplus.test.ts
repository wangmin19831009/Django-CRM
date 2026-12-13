import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { apiRequest } from '#lib/api-helpers.js';
import { setEduPlusConfig } from '../../../../test/stubs/app-env-private.js';
import { actions, load as loadLogin } from './+page.server.js';
import { load as loadTenant } from './[tenant_code]/+page.server.js';
import { load as loadCallback } from './eduplus/callback/+page.server.js';
import { actions as verifyActions, load as loadVerify } from './verify/+page.server.js';
import { actions as orgActions, load as loadOrg } from '../org/+page.server.js';
import { actions as createOrgActions, load as loadCreateOrg } from '../org/new/+page.server.js';

vi.mock('#lib/api-helpers.js', () => ({ apiRequest: vi.fn() }));
vi.mock('axios', async (importOriginal) => {
  const { default: actual } = await importOriginal<typeof import('axios')>();
  return { default: { get: vi.fn(), post: vi.fn(), isAxiosError: actual.isAxiosError } };
});

const TICKET = 'eduplus_login_ticket';
const CALLBACK = '/login/eduplus/callback';
const AUTHORIZE =
  'https://idp.example.test/authorize?response_type=code&state=fresh&code_challenge_method=S256&code_challenge=challenge';
const DENIED =
  'Your EduPlus account is not a member of this organization in EPCRM. Ask an organization administrator to add you.';
const TENANT = 'north-school';
const ORG = '11111111-2222-3333-4444-555555555555';
const DAY = 86400;

const START = { authorize_url: AUTHORIZE, login_ticket: 'ticket' };
const SESSION = {
  access_token: 'access',
  refresh_token: 'refresh',
  user: { id: 'user', email: 'person@example.test' },
  org: { id: ORG }
};
const ticketOptions = { path: CALLBACK, httpOnly: true, secure: true, sameSite: 'lax' };

function visit(
  path: string,
  initialCookies: Record<string, string> = {},
  fields?: Record<string, string>
) {
  const url = new URL(path, 'https://crm.example.test');
  const body = fields && new URLSearchParams(fields);
  return {
    url,
    request: new Request(url, body ? { method: 'POST', body } : undefined),
    getClientAddress: () => '198.51.100.7',
    params: { tenant_code: TENANT },
    locals: {
      user: initialCookies.jwt_access ? { id: 'user' } : undefined,
      org: initialCookies.jwt_access ? { id: ORG } : undefined
    },
    setHeaders: vi.fn(),
    cookies: {
      get: vi.fn((name: string) => initialCookies[name]),
      set: vi.fn(),
      delete: vi.fn()
    }
  };
}

type Visit = ReturnType<typeof visit>;
const submit = (event: Visit) =>
  actions.default(event as unknown as Parameters<typeof actions.default>[0]);
const tenant = (event: Visit) => loadTenant(event as unknown as Parameters<typeof loadTenant>[0]);
const callback = (event: Visit) =>
  loadCallback(event as unknown as Parameters<typeof loadCallback>[0]);
const login = (event: Visit) => loadLogin(event as unknown as Parameters<typeof loadLogin>[0]);

function expectPost(flow: string, body: Record<string, string>) {
  expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
    `/auth/eduplus/${flow}/`,
    {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.7' },
      logErrors: false,
      body
    },
    {}
  );
}

function expectSession(cookies: Visit['cookies']) {
  const session = { path: '/', httpOnly: true, secure: true, sameSite: 'lax' };
  expect(cookies.set.mock.calls).toEqual([
    ['jwt_access', 'access', { ...session, maxAge: DAY }],
    ['jwt_refresh', 'refresh', { ...session, maxAge: 365 * DAY }],
    ['org', ORG, { ...session, sameSite: 'strict', maxAge: 365 * DAY }]
  ]);
}

beforeEach(() => {
  vi.resetAllMocks();
  setEduPlusConfig('true', 'production');
});

afterEach(() => setEduPlusConfig());

describe('sign in by organization code', () => {
  it('loads only the EduPlus form without setting Google cookies', async () => {
    const event = visit('/login?code=old-google-code&state=old-google-state');
    await expect(login(event)).resolves.toEqual({ eduplusEnabled: true });
    expect(event.cookies.set).not.toHaveBeenCalled();
    expect(apiRequest).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('starts sign-in, saves a callback-only ticket and redirects to EduPlus', async () => {
    vi.mocked(apiRequest).mockResolvedValue(START);
    const event = visit('/login', {}, { tenant_code: ` ${TENANT} ` });
    await expect(submit(event)).rejects.toMatchObject({ status: 303, location: AUTHORIZE });
    expectPost('start', { tenant_code: TENANT });
    expect(event.cookies.set).toHaveBeenCalledExactlyOnceWith(TICKET, 'ticket', {
      ...ticketOptions,
      maxAge: 600
    });
  });

  it('keeps a signed-in user in CRM on form submission', async () => {
    const event = visit('/login', { jwt_access: 'session' }, { tenant_code: TENANT });
    await expect(submit(event)).rejects.toMatchObject({ status: 303, location: '/' });
    expect(apiRequest).not.toHaveBeenCalled();
    expect(event.cookies.set).not.toHaveBeenCalled();
  });

  it.each([403, 404])('keeps the form and hides backend details for a %s', async (status) => {
    vi.mocked(apiRequest).mockRejectedValue({
      status,
      message: 'Private backend detail',
      body: { error: 'Private backend detail' }
    });
    const event = visit('/login', {}, { tenant_code: TENANT });
    await expect(submit(event)).resolves.toMatchObject({
      status,
      data: {
        tenantCode: TENANT,
        error:
          'We could not open that organization. Check the code, or ask your organization administrator.'
      }
    });
    expect(event.cookies.set).not.toHaveBeenCalled();
  });

  it('lets the caller retry after the rate limit without showing API details', async () => {
    vi.mocked(apiRequest).mockRejectedValueOnce({ status: 429, body: { detail: 'Internal' } });
    const event = visit('/login', {}, { tenant_code: TENANT });
    await expect(submit(event)).resolves.toMatchObject({
      status: 429,
      data: { tenantCode: TENANT, error: 'Too many attempts. Wait a minute and try again.' }
    });
    expect(event.cookies.set).not.toHaveBeenCalled();
  });

  it('requires an organization code before contacting the API', async () => {
    await expect(submit(visit('/login', {}, { tenant_code: ' ' }))).resolves.toMatchObject({
      status: 400,
      data: { error: 'Enter your organization code.' }
    });
    expect(apiRequest).not.toHaveBeenCalled();
  });
});

describe('EduPlus callback', () => {
  const path = `${CALLBACK}?code=returned-code&state=returned-state`;

  it('spends and clears the ticket, sets the session and redirects home', async () => {
    vi.mocked(apiRequest).mockResolvedValue(SESSION);
    const event = visit(path, { [TICKET]: 'ticket' });
    await expect(callback(event)).rejects.toMatchObject({ status: 303, location: '/' });
    expectPost('callback', {
      code: 'returned-code',
      state: 'returned-state',
      login_ticket: 'ticket'
    });
    expect(event.cookies.delete).toHaveBeenCalledExactlyOnceWith(TICKET, ticketOptions);
    expectSession(event.cookies);
  });

  it('discards the ticket if a session was established in another tab', async () => {
    const event = visit(path, { [TICKET]: 'ticket', jwt_access: 'session' });
    await expect(callback(event)).rejects.toMatchObject({ status: 303, location: '/' });
    expect(apiRequest).not.toHaveBeenCalled();
    expect(event.cookies.delete).toHaveBeenCalledExactlyOnceWith(TICKET, ticketOptions);
    expect(event.cookies.set).not.toHaveBeenCalled();
  });

  it('clears the ticket on access denied and does not change the session', async () => {
    vi.mocked(apiRequest).mockRejectedValue({ status: 403, message: 'Private backend detail' });
    const event = visit(path, { [TICKET]: 'ticket' });
    await expect(callback(event)).resolves.toEqual({ status: 403, error: DENIED });
    expect(event.cookies.delete).toHaveBeenCalledExactlyOnceWith(TICKET, ticketOptions);
    expect(event.cookies.set).not.toHaveBeenCalled();
  });

  it('asks the user to sign in again when the ticket is missing', async () => {
    const event = visit(path);
    await expect(callback(event)).resolves.toEqual({
      status: 400,
      error: 'Your sign-in session has expired. Sign in again.'
    });
    expect(apiRequest).not.toHaveBeenCalled();
    expect(event.cookies.set).not.toHaveBeenCalled();
  });

  it('clears the ticket on an identity provider error without displaying its text', async () => {
    const event = visit(`${path}&error=access_denied&error_description=private`, {
      [TICKET]: 'ticket'
    });
    await expect(callback(event)).resolves.toEqual({
      status: 400,
      error: 'Could not sign in with EduPlus. Go back to sign in and try again.'
    });
    expect(apiRequest).not.toHaveBeenCalled();
    expect(event.cookies.delete).toHaveBeenCalledExactlyOnceWith(TICKET, ticketOptions);
    expect(event.cookies.set).not.toHaveBeenCalled();
  });

  it('rejects an incomplete callback without exchanging the code', async () => {
    const event = visit(`${CALLBACK}?code=returned-code`, { [TICKET]: 'ticket' });
    await expect(callback(event)).resolves.toMatchObject({ status: 400 });
    expect(apiRequest).not.toHaveBeenCalled();
    expect(event.cookies.delete).toHaveBeenCalledExactlyOnceWith(TICKET, ticketOptions);
  });
});

describe('EduPlus workbench entry', () => {
  const path = `/login/${TENANT}`;

  const query = '?eduplus_handoff_code=unused&eduplus_state=ignored&tenant_code=other-school';

  it.each(['', query, '?eduplus_handoff_code='])(
    'starts PKCE for the route organization only, ignoring query %s',
    async (search) => {
      setEduPlusConfig('true', 'development');
      vi.mocked(apiRequest).mockResolvedValue(START);
      const event = visit(path + search);
      await expect(tenant(event)).rejects.toMatchObject({ status: 303, location: AUTHORIZE });
      expectPost('start', { tenant_code: TENANT });
      expect(event.cookies.set).toHaveBeenCalledExactlyOnceWith(TICKET, 'ticket', {
        ...ticketOptions,
        secure: false,
        maxAge: 600
      });
      expect(event.setHeaders).toHaveBeenCalledWith({
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer'
      });
    }
  );

  it('redirects a signed-in user home without starting another login', async () => {
    const event = visit(path + query, { jwt_access: 'session' });
    await expect(tenant(event)).rejects.toMatchObject({ status: 303, location: '/' });
    expect(apiRequest).not.toHaveBeenCalled();
    expect(event.cookies.set).not.toHaveBeenCalled();
    expect(event.cookies.delete).not.toHaveBeenCalled();
  });
});

describe('organization switching', () => {
  it.each([
    [403, 'You can’t access this organization. Ask an organization administrator for help.'],
    [500, 'Failed to switch organization']
  ])(
    'shows the safe message for API status %s and leaves the session alone',
    async (status, error) => {
      vi.mocked(axios.post).mockRejectedValueOnce({
        isAxiosError: true,
        response: { status, data: { error: 'Internal' } }
      });
      const event = visit('/org?/selectOrg', { jwt_access: 'session' }, { org_id: ORG });
      await expect(
        orgActions.selectOrg(event as unknown as Parameters<typeof orgActions.selectOrg>[0])
      ).resolves.toMatchObject({ status, data: { error } });
      expect(event.cookies.set).not.toHaveBeenCalled();
    }
  );
});

describe('feature switch', () => {
  it('disables organization creation by page and direct POST while keeping the picker', async () => {
    vi.mocked(apiRequest).mockResolvedValueOnce({
      organizations: [{ id: ORG, name: 'North', role: 'ADMIN' }]
    });
    const event = visit('/org', { jwt_access: 'session' });
    await expect(loadOrg(event as unknown as Parameters<typeof loadOrg>[0])).resolves.toMatchObject(
      {
        orgs: [{ id: ORG, name: 'North', role: 'ADMIN' }],
        currentOrgId: ORG,
        canCreateOrg: false
      }
    );
    const create = visit('/org/new');
    await expect(
      loadCreateOrg(create as unknown as Parameters<typeof loadCreateOrg>[0])
    ).rejects.toMatchObject({
      status: 303,
      location: '/org'
    });
    await expect(
      createOrgActions.default(create as unknown as Parameters<typeof createOrgActions.default>[0])
    ).rejects.toMatchObject({
      status: 303,
      location: '/org'
    });
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(apiRequest).toHaveBeenCalledWith('/auth/me/', expect.any(Object), {
      cookies: event.cookies
    });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('keeps old magic links off the EduPlus login flow', async () => {
    const event = visit('/login/verify?token=old-link');
    await expect(
      loadVerify(event as unknown as Parameters<typeof loadVerify>[0])
    ).rejects.toMatchObject({
      status: 303,
      location: '/login'
    });
    await expect(
      verifyActions.default(event as unknown as Parameters<typeof verifyActions.default>[0])
    ).rejects.toMatchObject({
      status: 303,
      location: '/login'
    });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('leaves the Google page, email action, magic-link verify and org picker unchanged when off', async () => {
    setEduPlusConfig('false');
    const event = visit('/login');
    const result = await login(event);
    expect(result).toMatchObject({
      eduplusEnabled: false,
      google_url: expect.stringContaining('https://accounts.google.com/')
    });
    expect(event.cookies.set).toHaveBeenCalledWith(
      'oauth_state',
      expect.any(String),
      expect.any(Object)
    );
    await expect(submit(visit('/login', {}, { email: 'person@example.test' }))).resolves.toEqual({
      success: true
    });
    expect(axios.post).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('/api/auth/magic-link/request/'),
      { email: 'person@example.test' },
      expect.any(Object)
    );
    const verify = visit('/login/verify?token=old-link');
    await expect(
      loadVerify(verify as unknown as Parameters<typeof loadVerify>[0])
    ).resolves.toEqual({});
    const org = visit('/org');
    await expect(loadOrg(org as unknown as Parameters<typeof loadOrg>[0])).resolves.toEqual({
      orgs: [],
      canCreateOrg: true,
      currentOrgId: null
    });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('does not call new login endpoints when off', async () => {
    setEduPlusConfig('false');
    await expect(tenant(visit(`/login/${TENANT}`))).rejects.toMatchObject({
      status: 303,
      location: '/login'
    });
    await expect(
      callback(visit(`${CALLBACK}?code=c&state=s`, { [TICKET]: 'ticket' }))
    ).rejects.toMatchObject({ status: 303, location: '/login' });
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
