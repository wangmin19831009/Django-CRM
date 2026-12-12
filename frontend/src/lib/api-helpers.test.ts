import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';

vi.mock('$app/env/public', () => ({ PUBLIC_DJANGO_API_URL: 'http://api.test' }));

const { apiRequest } = await import('#lib/api-helpers.js');
const cookies = { get: () => 'token' } as any;

function answer(status: number, body: any) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: false,
      status,
      statusText: 'x',
      json: async () => body
    })
  );
}

describe('apiRequest expectedStatuses', () => {
  let logged: MockInstance;
  beforeEach(() => {
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    logged.mockRestore();
  });

  it('throws an expected status with its status and body, and logs nothing', async () => {
    answer(404, { detail: 'Not found.' });
    await expect(
      apiRequest('/objects/', { quietErrors: true, expectedStatuses: [404] }, { cookies })
    ).rejects.toMatchObject({ status: 404, body: { detail: 'Not found.' } });
    expect(logged).not.toHaveBeenCalled();
  });

  it('logs nothing for an expected status without quietErrors either', async () => {
    answer(404, {});
    await expect(
      apiRequest('/objects/', { expectedStatuses: [404] }, { cookies })
    ).rejects.toMatchObject({ status: 404 });
    expect(logged).not.toHaveBeenCalled();
  });

  it('still logs a status that is not expected', async () => {
    answer(500, { detail: 'boom' });
    await expect(
      apiRequest('/objects/', { quietErrors: true, expectedStatuses: [404] }, { cookies })
    ).rejects.toMatchObject({ status: 500 });
    expect(logged).toHaveBeenCalled();
  });

  it('is unchanged without the option', async () => {
    answer(404, {});
    await expect(apiRequest('/objects/', { quietErrors: true }, { cookies })).rejects.toMatchObject(
      { status: 404 }
    );
    expect(logged).toHaveBeenCalled();
  });
});

describe('apiRequest and a switched-off module', () => {
  let logged: MockInstance;
  beforeEach(() => {
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    logged.mockRestore();
  });

  const refusal = {
    detail: 'Tickets is switched off for this organization.',
    code: 'module_off',
    module: 'tickets'
  };

  it('throws a module_off refusal with its body and logs nothing', async () => {
    for (const options of [{}, { quietErrors: true }]) {
      answer(404, refusal);
      await expect(apiRequest('/cases/', options, { cookies })).rejects.toMatchObject({
        status: 404,
        body: refusal
      });
    }
    expect(logged).not.toHaveBeenCalled();
  });

  it('still logs any other 404', async () => {
    answer(404, { detail: 'Not found.', code: 'not_found' });
    await expect(apiRequest('/cases/x/', {}, { cookies })).rejects.toMatchObject({ status: 404 });
    expect(logged).toHaveBeenCalled();
  });
});

it('forwards the negotiated locale on concurrent requests without persisting it', async () => {
  const { paraglideMiddleware } = await import('#lib/paraglide/server.js');
  const { cookieName } = await import('#lib/paraglide/runtime.js');
  const sent = new Map<string, string | null>();
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    sent.set(new URL(url).pathname, new Headers(options.headers).get('accept-language'));
    return Response.json({});
  });
  try {
    const requests = [
      ['ja', 'zh-CN', 'ja'],
      ['invalid', 'fr, zh-tw;q=0.9, ko;q=0.1', 'zh-TW'],
      ['', 'fr, ko-KR', 'ko'],
      ['', 'zh-CN;q=0, de', 'en']
    ];
    await Promise.all(
      requests.map(async ([choice, language, expected]) => {
        const request = new Request('http://app.test/login', {
          headers: { cookie: `${cookieName}=${choice}`, 'Accept-Language': language }
        });
        const response = await paraglideMiddleware(request, async ({ locale }) => {
          expect(locale).toBe(expected);
          await Promise.resolve();
          await apiRequest('/' + expected + '/', {}, {});
          return new Response();
        });
        expect(response.headers.has('set-cookie')).toBe(false);
        expect(sent.get('/api/' + expected + '/')).toBe(expected);
      })
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
