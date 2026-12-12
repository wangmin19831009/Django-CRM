import { m } from '#lib/paraglide/messages.js';
import { fail, redirect } from '@sveltejs/kit';
import { createSupportTicket, SUPPORT_CATEGORIES } from '#lib/server/v2/support.js';
import { readableError } from '#lib/server/v2/form-errors.js';
import { apiStatus } from '#lib/api-errors.js';
import type { Actions } from './$types';

export function load() {
  return { categories: SUPPORT_CATEGORIES };
}

export const actions: Actions = {
  default: async ({ cookies, request }) => {
    const form = await request.formData();
    const subject = form.get('subject')?.toString().trim() ?? '';
    const category = form.get('category')?.toString() ?? '';
    const body = form.get('body')?.toString().trim() ?? '';
    const picked = form.get('attachment');
    const attachment =
      picked && typeof picked === 'object' && 'size' in picked && picked.size > 0 ? picked : null;

    if (!subject || !body || !SUPPORT_CATEGORIES.some((item) => item.value === category)) {
      return fail(400, {
        subject,
        category,
        body,
        error: m.support_help_add_a_subject_choose_a_category_and()
      });
    }

    let ticket;
    try {
      ticket = await createSupportTicket({ cookies }, { subject, category, body, attachment });
    } catch (error) {
      // The queue is an enterprise feature, so a 404 here is the deployment
      // saying it has none, not a bad request. The list page hides the button
      // that leads here in that case, but the URL is still typeable.
      return fail(400, {
        subject,
        category,
        body,
        error:
          apiStatus(error) === 404
            ? m.support_help_this_deployment_has_no_bottlecrm_support_queue()
            : readableError(error, m.support_help_could_not_open_this_support_ticket())
      });
    }
    redirect(303, `/help/${ticket.id}`);
  }
};
