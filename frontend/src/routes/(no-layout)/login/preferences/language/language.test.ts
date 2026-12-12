import { expect, it, vi } from 'vitest';
import { cookieName } from '#lib/paraglide/runtime.js';
import { POST } from './+server.js';

function submit(locale: string, returnTo: string) {
  const url = new URL('https://crm.test/login/preferences/language');
  const request = new Request(url, {
    method: 'POST',
    body: new URLSearchParams({ locale, returnTo })
  });
  const cookies = { set: vi.fn(), delete: vi.fn() };
  return { cookies, response: POST({ request, cookies, url } as any) };
}

it('changes only the language cookie, then returns to the same filtered page', async () => {
  const path = '/leads?tag=a&tag=b';
  const { response, cookies } = submit('zh-TW', path);
  await expect(response).rejects.toMatchObject({ status: 303, location: path });
  expect(cookies.set).toHaveBeenCalledExactlyOnceWith(
    cookieName,
    'zh-TW',
    expect.objectContaining({
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'lax'
    })
  );
  expect(cookies.delete).not.toHaveBeenCalled();
});

it.each([
  ['fr', '/login'],
  ['en', 'https://outside.test/'],
  ['en', '//outside.test'],
  ['ja', '/\\outside.test'],
  ['ko', '/x/..//outside.test']
])('rejects %s and %s without writing a cookie', async (locale, path) => {
  const { response, cookies } = submit(locale, path);
  await expect(response).rejects.toMatchObject({ status: 400 });
  expect(cookies.set).not.toHaveBeenCalled();
});
