import { m } from '#lib/paraglide/messages.js';
import { fail, redirect } from '@sveltejs/kit';
import {
  getLeadPipelines,
  createPipeline,
  renamePipeline,
  deletePipeline,
  createStage,
  updateStage,
  deleteStage,
  moveStage
} from '#lib/server/v2/lead-pipelines.js';
import { readableError } from '#lib/server/v2/form-errors.js';
import { apiStatus } from '#lib/api-errors.js';
import type { Actions, PageServerLoad } from './$types';

/** `?pipeline=<id>` picks whose stages are shown; see `getLeadPipelines`. */
export const load: PageServerLoad = async ({ cookies, url }) => {
  return getLeadPipelines({ cookies }, url.searchParams.get('pipeline'));
};

function readStage(form: FormData) {
  return {
    name: form.get('name')?.toString().trim() ?? '',
    stageType: form.get('stage_type')?.toString() ?? 'open',
    mapsToStatus: form.get('maps_to_status')?.toString() ?? '',
    winProbability: form.get('win_probability')?.toString().trim() ?? ''
  };
}

/**
 * Run one write and turn its refusal into a sentence under `key`. Every write
 * here is admin-only in `leads/views/kanban_views.py`; `can_edit` only hides
 * the controls, so a 403 is still answered with a sentence rather than the raw
 * backend string.
 */
async function attempt(key: string, fallback: string, write: () => Promise<unknown>) {
  try {
    await write();
  } catch (err) {
    if (apiStatus(err) === 403)
      return fail(403, {
        [key]: { error: m.settings_lead_pipelines_only_an_admin_can_change_lead_pipelines() }
      });
    return fail(400, { [key]: { error: readableError(err, fallback) } });
  }
  return null;
}

export const actions: Actions = {
  async createPipeline(event) {
    const form = await event.request.formData();
    const name = form.get('name')?.toString().trim() ?? '';
    if (!name)
      return fail(400, {
        createPipeline: { error: m.settings_lead_pipelines_give_the_pipeline_a_name() }
      });
    let createdId = '';
    const refused = await attempt(
      'createPipeline',
      m.settings_lead_pipelines_could_not_create_the_pipeline(),
      async () => {
        createdId = (await createPipeline(event, { name })).id;
      }
    );
    if (refused) return refused;
    // Straight to the new pipeline, so its seeded stages are what is on screen.
    redirect(303, `/settings/lead-pipelines?pipeline=${encodeURIComponent(createdId)}`);
  },

  async renamePipeline(event) {
    const form = await event.request.formData();
    const id = form.get('id')?.toString() ?? '';
    const name = form.get('name')?.toString().trim() ?? '';
    if (!id || !name)
      return fail(400, {
        renamePipeline: { error: m.settings_lead_pipelines_give_the_pipeline_a_name() }
      });
    return (
      (await attempt(
        'renamePipeline',
        m.settings_lead_pipelines_could_not_rename_the_pipeline(),
        () => renamePipeline(event, id, { name })
      )) ?? { renamed: true }
    );
  },

  async deletePipeline(event) {
    const form = await event.request.formData();
    const id = form.get('id')?.toString() ?? '';
    if (!id)
      return fail(400, {
        deletePipeline: { error: m.settings_lead_pipelines_that_pipeline_could_not_be_identified() }
      });
    const refused = await attempt(
      'deletePipeline',
      m.settings_lead_pipelines_could_not_delete_the_pipeline(),
      () => deletePipeline(event, id)
    );
    if (refused) return refused;
    // Its `?pipeline=` id is gone now, so land on the list without it.
    redirect(303, '/settings/lead-pipelines');
  },

  async createStage(event) {
    const form = await event.request.formData();
    const pipelineId = form.get('pipeline_id')?.toString() ?? '';
    const values = readStage(form);
    if (!pipelineId || !values.name) {
      return fail(400, { stage: { error: m.settings_lead_pipelines_give_the_stage_a_name() } });
    }
    return (
      (await attempt('stage', m.settings_lead_pipelines_could_not_add_the_stage(), () =>
        createStage(event, pipelineId, values)
      )) ?? { saved: true }
    );
  },

  async updateStage(event) {
    const form = await event.request.formData();
    const id = form.get('id')?.toString() ?? '';
    const values = readStage(form);
    if (!id || !values.name)
      return fail(400, { stage: { error: m.settings_lead_pipelines_give_the_stage_a_name() } });
    return (
      (await attempt('stage', m.settings_lead_pipelines_could_not_save_the_stage(), () =>
        updateStage(event, id, values)
      )) ?? {
        saved: true
      }
    );
  },

  async deleteStage(event) {
    const form = await event.request.formData();
    const id = form.get('id')?.toString() ?? '';
    if (!id)
      return fail(400, {
        stageList: { error: m.settings_lead_pipelines_that_stage_could_not_be_identified() }
      });
    return (
      (await attempt('stageList', m.settings_lead_pipelines_could_not_delete_the_stage(), () =>
        deleteStage(event, id)
      )) ?? {
        deleted: true
      }
    );
  },

  async moveStage(event) {
    const form = await event.request.formData();
    const pipelineId = form.get('pipeline_id')?.toString() ?? '';
    const id = form.get('id')?.toString() ?? '';
    const direction = form.get('direction')?.toString();
    if (!pipelineId || !id || (direction !== 'up' && direction !== 'down')) {
      return fail(400, {
        stageList: { error: m.settings_lead_pipelines_that_stage_could_not_be_moved() }
      });
    }
    return (
      (await attempt('stageList', m.settings_lead_pipelines_could_not_reorder_the_stages(), () =>
        moveStage(event, pipelineId, id, direction)
      )) ?? { moved: true }
    );
  }
};
