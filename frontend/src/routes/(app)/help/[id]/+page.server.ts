import { m } from '#lib/paraglide/messages.js';
import { fail } from '@sveltejs/kit';
import { getSupportTicket, replyToSupportTicket } from '#lib/server/v2/support.js';
import { readableError } from '#lib/server/v2/form-errors.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, params }) => {
  return { ticket: await getSupportTicket({ cookies }, params.id) };
};

export const actions: Actions = {
  reply: async ({ cookies, params, request }) => {
    const form = await request.formData();
    const body = form.get('body')?.toString().trim() ?? '';
    const picked = form.get('attachment');
    const attachment =
      picked && typeof picked === 'object' && 'size' in picked && picked.size > 0 ? picked : null;
    if (!body && !attachment) {
      return fail(400, { body, error: m.support_help_write_a_reply_or_attach_a_file() });
    }
    try {
      await replyToSupportTicket({ cookies }, params.id, { body, attachment });
      return { sent: true };
    } catch (error) {
      return fail(400, {
        body,
        error: readableError(error, m.support_help_could_not_send_this_reply())
      });
    }
  }
};
