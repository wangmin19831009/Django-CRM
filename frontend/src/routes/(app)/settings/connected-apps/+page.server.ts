import { m } from '#lib/paraglide/messages.js';
import { fail } from '@sveltejs/kit';
import { apiStatus } from '#lib/api-errors.js';
import { readableError } from '#lib/server/v2/form-errors.js';
import {
  cleanName,
  connectApp,
  disconnectApp,
  isAppId,
  readConnectedApps,
  replaceKey
} from '#lib/server/v2/connected-apps.js';
import { MAX_APP_NAME } from '#lib/v2/connected-apps.js';
import type { Actions, PageServerLoad } from './$types';

/** Admins only; a non-admin gets `forbidden` from the read and a page that says so. */
export const load: PageServerLoad = async ({ cookies }) => readConnectedApps({ cookies });

const refused = (err: unknown, fallback: string) => {
  if (apiStatus(err) === 403)
    return m.settings_connected_apps_only_an_admin_can_manage_connected_apps();
  if (apiStatus(err) === 404) return m.settings_connected_apps_that_app_is_not_connected_any_more();
  return readableError(err, fallback);
};

const statusOf = (err: unknown) => {
  const status = apiStatus(err);
  return status !== undefined && Number.isInteger(status) && status >= 400 && status < 600
    ? status
    : 400;
};

export const actions: Actions = {
  /** The key in the reply is shown once by the page and is not kept anywhere else. */
  connect: async ({ cookies, request }) => {
    const form = await request.formData();
    const kind = form.get('kind')?.toString().trim() ?? '';
    const scopes = form.getAll('scopes').map(String);
    if (!kind) return fail(400, { error: m.settings_connected_apps_choose_an_app() });
    const body: { kind: string; name?: string; scopes: string[] } = { kind, scopes };
    if (form.has('name')) {
      const name = cleanName(form.get('name'));
      if (!name) {
        return fail(400, {
          error: m.settings_connected_apps_invalid_name_length({ max: MAX_APP_NAME })
        });
      }
      body.name = name;
    }
    try {
      const res = await connectApp({ cookies }, body);
      return { revealed: { how: 'connected' as const, name: res.app.name, key: res.key } };
    } catch (err) {
      return fail(statusOf(err), {
        error: refused(err, m.settings_connected_apps_could_not_connect_that_app())
      });
    }
  },

  replace: async ({ cookies, request }) => {
    const id = (await request.formData()).get('id');
    if (!isAppId(id)) return fail(400, { error: m.settings_connected_apps_which_app() });
    try {
      const res = await replaceKey({ cookies }, id);
      return { revealed: { how: 'replaced' as const, name: res.app.name, key: res.key } };
    } catch (err) {
      return fail(statusOf(err), {
        error: refused(err, m.settings_connected_apps_could_not_replace_that_key())
      });
    }
  },

  disconnect: async ({ cookies, request }) => {
    const id = (await request.formData()).get('id');
    if (!isAppId(id)) return fail(400, { error: m.settings_connected_apps_which_app() });
    try {
      await disconnectApp({ cookies }, id);
    } catch (err) {
      return fail(statusOf(err), {
        error: refused(err, m.settings_connected_apps_could_not_disconnect_that_app())
      });
    }
    return { disconnected: id };
  }
};
