/**
 * The shell's token refresh and org switch send the visitor's signed address
 * (`#lib/server/relay.js`): the API writes an audit row for each, and without
 * it the row records this server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// What Sentry captured: its wrapper captures, then calls the app's handler.
const captured = vi.hoisted(() => [] as unknown[]);
vi.mock('@sentry/sveltekit', () => ({
  sentryHandle:
    () =>
    ({ event, resolve }: any) =>
      resolve(event),
  handleErrorWithSentry: (handler: any) => (input: any) => {
    captured.push(input.error);
    return handler(input);
  }
}));
// `sequence` needs SvelteKit's request store, which only a running server has.
// Sentry's handle is a pass-through here, so the app's own handle is the last.
vi.mock('@sveltejs/kit/hooks', () => ({
  sequence: (...handles: any[]) => handles[handles.length - 1]
}));
vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

const axios = (await import('axios')).default;
// The stub that vitest.config.js aliases `$app/env/private` to, so this is the module the code
// under test reads. Imported by path because only the stub has a setter.
const { setEduPlusConfig, setRelaySecret } = await import('../test/stubs/app-env-private.js');
const { handle, handleError } = await import('./hooks.server.js');

const SECRET = 'r'.repeat(48);
const VISITOR = '198.51.100.7';
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0 Safari/537.36';
const SIGNED = {
  'X-Forwarded-For': VISITOR,
  'X-BottleCRM-Relay-Secret': SECRET,
  'X-BottleCRM-Client-IP': VISITOR,
  'X-BottleCRM-User-Agent': BROWSER
};
const ORG = '11111111-2222-3333-4444-555555555555';

const jwt = (claims: Record<string, unknown>) =>
  ['h', Buffer.from(JSON.stringify(claims)).toString('base64url'), 's'].join('.');
const hourFromNow = () => Math.floor(Date.now() / 1000) + 3600;

function event(jar: Record<string, string>) {
  return {
    url: new URL('http://app.test/login'),
    request: new Request('http://app.test/login', { headers: { 'user-agent': BROWSER } }),
    route: { id: '/(no-layout)/login' },
    locals: {},
    cookies: {
      get: (name: string) => jar[name],
      set: vi.fn(),
      delete: vi.fn()
    },
    getClientAddress: () => VISITOR
  } as any;
}

const resolve = vi.fn(async () => new Response('ok'));

const callTo = (path: string) =>
  vi.mocked(axios.post).mock.calls.find(([url]) => String(url).endsWith(path));

beforeEach(() => {
  setRelaySecret(SECRET);
  vi.mocked(axios.post).mockReset();
});

afterEach(() => {
  setRelaySecret(undefined);
  setEduPlusConfig();
});

describe('hooks.server.ts relays the visitor', () => {
  it('on a token refresh', async () => {
    vi.mocked(axios.post).mockResolvedValue({
      data: { access: jwt({ user_id: 'u', exp: hourFromNow() }) }
    });

    await handle({
      event: event({ jwt_access: jwt({ user_id: 'u', exp: 1 }), jwt_refresh: 'r-1' }),
      resolve
    });

    const [, body, config] = callTo('/auth/refresh-token/') as any[];
    expect(body).toEqual({ refresh: 'r-1' });
    expect(config.headers).toEqual(SIGNED);
  });

  it('on an org switch', async () => {
    vi.mocked(axios.post).mockResolvedValue({
      data: {
        access_token: jwt({ user_id: 'u', org_id: ORG, exp: hourFromNow() }),
        refresh_token: 'r-2',
        current_org: { id: ORG, name: 'Acme' }
      }
    });

    await handle({
      event: event({
        jwt_access: jwt({ user_id: 'u', exp: hourFromNow() }),
        jwt_refresh: 'r-1',
        org: ORG
      }),
      resolve
    });

    const [, , config] = callTo('/auth/switch-org/') as any[];
    expect(config.headers).toMatchObject(SIGNED);
    expect(config.headers.Authorization).toMatch(/^Bearer /);
  });

  it('sends only the pre-1.12 X-Forwarded-For without a secret', async () => {
    setRelaySecret(undefined);
    vi.mocked(axios.post).mockResolvedValue({ data: {} });

    await handle({
      event: event({ jwt_access: jwt({ user_id: 'u', exp: 1 }), jwt_refresh: 'r-3' }),
      resolve
    });

    expect((callTo('/auth/refresh-token/') as any[])[2].headers).toEqual({
      'X-Forwarded-For': VISITOR
    });
  });
});

describe('hooks.server.ts handleError', () => {
  beforeEach(() => {
    captured.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps a switched-off module out of Sentry, and still reports any other error', () => {
    const detail = 'Tickets is switched off for this organization.';
    const moduleOff = Object.assign(new Error(detail), {
      status: 404,
      body: { detail, code: 'module_off', module: 'tickets' }
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    handleError({ kind: 'unknown', error: moduleOff } as any);
    expect(captured).toEqual([]);
    const other = new Error('boom');
    handleError({ kind: 'unknown', error: other } as any);
    expect(captured).toEqual([other]);
  });

  it('shows a module the API calls switched off as the module page', () => {
    const detail = 'Tickets is switched off for this organization.';
    const error = Object.assign(new Error(detail), {
      status: 404,
      body: { detail, code: 'module_off', module: 'tickets' }
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(handleError({ kind: 'unknown', error } as any)).toEqual({
      status: 404,
      message: detail,
      code: 'module_off',
      module: 'tickets'
    });
    expect(log).not.toHaveBeenCalled();
  });

  it('exposes specific app copy, not framework copy or a status-only placeholder', () => {
    expect(
      handleError({
        kind: 'app',
        error: { status: 404, message: '商談が見つかりません。' }
      } as any)
    ).toEqual({ localizedMessage: '商談が見つかりません。' });
    expect(
      handleError({
        kind: 'framework',
        error: { status: 404, message: 'Not Found' }
      } as any)
    ).toBeUndefined();
    expect(
      handleError({
        kind: 'app',
        error: { status: 403, message: 'Error: 403' }
      } as any)
    ).toBeUndefined();
  });

  it('still prints the stack of any other unexpected error, and only the stack', () => {
    const error = Object.assign(new Error('boom'), { config: { headers: { Authorization: 'x' } } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(handleError({ kind: 'unknown', error } as any)).toBeUndefined();
    expect(log).toHaveBeenCalledWith(error.stack);
    expect(handleError({ kind: 'app', error: { status: 404 } } as any)).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe('EduPlus login in the server hook', () => {
  it.each(['/login/north', '/login/eduplus/callback'])(
    'treats %s as public with the feature off',
    async (path) => {
      const incoming = event({});
      incoming.url = new URL(path, 'http://app.test');
      await expect(handle({ event: incoming, resolve })).resolves.toMatchObject({ status: 200 });
      expect(axios.post).not.toHaveBeenCalled();
    }
  );

  it.each(['/login', '/login/north', '/login/eduplus/callback'])(
    'exposes the current session at %s without switching org or tracing query parameters',
    async (path) => {
      setEduPlusConfig('true');
      const incoming = event({ jwt_access: jwt({ user_id: 'u', exp: hourFromNow() }), org: ORG });
      incoming.url = new URL(
        `${path}?eduplus_handoff_code=unused&eduplus_state=ignored`,
        'http://app.test'
      );
      const setAttribute = vi.fn();
      incoming.tracing = { root: { setAttribute } };
      await handle({ event: incoming, resolve });
      expect(incoming.locals.user).toMatchObject({ id: 'u' });
      expect(axios.post).not.toHaveBeenCalled();
      expect(setAttribute).toHaveBeenCalledExactlyOnceWith('http.url', 'http://app.test' + path);
    }
  );

  it('refreshes an expired access token before workbench entry', async () => {
    setEduPlusConfig('true');
    const incoming = event({ jwt_access: jwt({ user_id: 'u', exp: 1 }), jwt_refresh: 'r-1' });
    incoming.url = new URL('http://app.test/login/north');
    vi.mocked(axios.post).mockResolvedValue({
      data: { access: jwt({ user_id: 'u', exp: hourFromNow() }) }
    });
    await handle({ event: incoming, resolve });
    expect(incoming.locals.user).toMatchObject({ id: 'u' });
    expect(callTo('/auth/refresh-token/')).toBeDefined();
  });

  it('lets the callback replace a stale session and keeps the code out of the trace', async () => {
    setEduPlusConfig('true');
    const incoming = event({
      jwt_access: jwt({ user_id: 'u', exp: 1 }),
      jwt_refresh: 'expired-refresh',
      org: ORG
    });
    incoming.url = new URL('http://app.test/login/eduplus/callback?code=idp-code');
    const setAttribute = vi.fn();
    incoming.tracing = { root: { setAttribute } };
    await expect(handle({ event: incoming, resolve })).resolves.toMatchObject({ status: 200 });
    expect(axios.post).not.toHaveBeenCalled();
    expect(setAttribute).toHaveBeenCalledExactlyOnceWith(
      'http.url',
      'http://app.test/login/eduplus/callback'
    );
  });

  it('opens the home page on a cross-site sign-in redirect without the Strict org cookie', async () => {
    setEduPlusConfig('true', 'production');
    const incoming = event({ jwt_access: jwt({ user_id: 'u', org_id: ORG, exp: hourFromNow() }) });
    incoming.url = new URL('http://app.test/');
    await expect(handle({ event: incoming, resolve })).resolves.toMatchObject({ status: 200 });
    expect(incoming.locals.org).toMatchObject({ id: ORG });
    expect(incoming.cookies.set).toHaveBeenCalledExactlyOnceWith('org', ORG, {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      maxAge: 365 * 86400
    });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('continues to require an org selection with the feature off', async () => {
    const incoming = event({ jwt_access: jwt({ user_id: 'u', org_id: ORG, exp: hourFromNow() }) });
    incoming.url = new URL('http://app.test/');
    await expect(handle({ event: incoming, resolve })).rejects.toMatchObject({
      status: 307,
      location: '/org'
    });
    expect(incoming.cookies.set).not.toHaveBeenCalled();
  });
});

it('skips session rotation only for the language POST', async () => {
  const e = event({ jwt_access: jwt({ exp: 1 }), jwt_refresh: 'expired', org: ORG });
  e.url = new URL('http://app.test/login/preferences/language');
  e.route.id = '/(no-layout)/login/preferences/language';
  e.request = new Request(e.url, { method: 'POST' });
  await handle({ event: e, resolve });
  expect(axios.post).not.toHaveBeenCalled();
  expect(e.cookies.set).not.toHaveBeenCalled();
  expect(e.cookies.delete).not.toHaveBeenCalled();
});
