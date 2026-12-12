import { m } from '#lib/paraglide/messages.js';
import { fail } from '@sveltejs/kit';
import { apiStatus } from '#lib/api-errors.js';
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead
} from '#lib/server/v2/notifications.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  return await getNotifications({ cookies });
};

export const actions: Actions = {
  /**
   * Mark one notification read. The page updates optimistically and calls this
   * to persist; `markNotificationRead` hits the recipient-scoped endpoint, so a
   * forged id for someone else's notification is a 404 there, not a write.
   */
  read: async ({ cookies, request }) => {
    const form = await request.formData();
    const id = form.get('id')?.toString() ?? '';
    if (!id) return fail(400, { error: m.user_notifications_notification_id_required() });

    try {
      await markNotificationRead({ cookies }, id);
    } catch (err) {
      return fail(apiStatus(err) === 404 ? 404 : 500, {
        error: m.user_notifications_mark_read_failed()
      });
    }
    return { ok: true };
  },

  /** Mark every unread notification read. */
  readAll: async ({ cookies }) => {
    try {
      await markAllNotificationsRead({ cookies });
    } catch {
      return fail(500, { error: m.user_notifications_mark_all_read_failed() });
    }
    return { ok: true };
  }
};
