<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  /**
   * Editing a task.
   *
   * Same single "attached to" question as the new-task form, plus the two
   * hidden originals that let the save tell a real change from a re-send.
   * See the action for why that distinction matters here.
   */
  import RecordFieldInputs from '#lib/v2/components/RecordFieldInputs.svelte';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import { ChevronRight } from '@lucide/svelte';
  import { isOn } from '#lib/v2/modules.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const KINDS = [
    { key: '', label: m.work_tasks_parent_none() },
    { key: 'account', label: m.work_tasks_an_account() },
    { key: 'opportunity', label: m.work_tasks_a_deal(), module: 'deals' },
    { key: 'case', label: m.work_tasks_a_ticket(), module: 'tickets' },
    { key: 'lead', label: m.work_tasks_a_lead(), module: 'leads' },
    { key: 'project', label: m.work_tasks_a_project(), module: 'projects' }
  ];
  let kinds = $derived(
    KINDS.filter(
      (k) => !k.module || isOn(data.modules, k.module) || k.key === data.form.parent_kind
    )
  );

  let values = $derived(form?.values ?? data.form);
  let kind = $state(untrack(() => form?.values?.parent_kind ?? data.form.parent_kind ?? ''));
  let options = $derived(kind ? (data.parents[kind] ?? []) : []);
  let currentId = $derived(form?.values?.parent_id ?? data.form.parent_id ?? '');
</script>

<PageHeader title={m.work_tasks_edit_task()} record center width="62ch">
  {#snippet crumb()}
    <a href={resolve('tasks')}>{m.nav_tasks()}</a>
    <ChevronRight size={12} />
    <a href={resolve(`tasks/${data.task.id}`)}>{data.task.title}</a>
    <ChevronRight size={12} />
    <span>{m.common_edit()}</span>
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <form
    method="POST"
    action="?/save"
    use:enhance
    class="v2-pad"
    style="padding-top:18px;padding-bottom:36px;max-width:62ch;margin-left:auto;margin-right:auto"
  >
    {#if form?.error}
      <p style="color:var(--v2-rust);font-size:12.5px;margin:0 0 14px" role="alert">{form.error}</p>
    {/if}

    <input type="hidden" name="parent_kind_original" value={data.form.parent_kind} />
    <input type="hidden" name="parent_id_original" value={data.form.parent_id} />

    <label class="v2-field">
      <span class="v2-label">{m.work_tasks_task()}</span>
      <input class="v2-input" name="title" required maxlength="200" value={values.title ?? ''} />
    </label>

    <div style="display:flex;gap:12px;flex-wrap:wrap">
      <label class="v2-field" style="flex:1;min-width:150px">
        <span class="v2-label">{m.common_priority()}</span>
        <select class="v2-input" name="priority" value={values.priority ?? 'Medium'}>
          <option value="Low">{m.enum_task_priority_low()}</option>
          <option value="Medium">{m.enum_task_priority_medium()}</option>
          <option value="High">{m.enum_task_priority_high()}</option>
        </select>
      </label>
      <label class="v2-field" style="flex:1;min-width:150px">
        <span class="v2-label">{m.common_status()}</span>
        <select class="v2-input" name="status" value={values.status ?? 'New'}>
          <option value="New">{m.enum_task_status_new()}</option>
          <option value="In Progress">{m.enum_task_status_in_progress()}</option>
          <option value="Completed">{m.enum_task_status_completed()}</option>
        </select>
      </label>
      <label class="v2-field" style="flex:1;min-width:150px">
        <span class="v2-label">{m.work_tasks_due()}</span>
        <input class="v2-input" type="date" name="due_date" value={values.due_date ?? ''} />
      </label>
    </div>

    <label class="v2-field">
      <span class="v2-label">{m.work_tasks_attached_to()}</span>
      <select class="v2-input" name="parent_kind" bind:value={kind}>
        {#each kinds as k (k.key)}
          <option value={k.key}>{k.label}</option>
        {/each}
      </select>
    </label>

    {#if kind}
      <label class="v2-field">
        <span class="v2-label">{m.work_tasks_which_one()}</span>
        <select class="v2-input" name="parent_{kind}" required>
          <option value="">{m.work_tasks_choose()}</option>
          {#each options as option (option.id)}
            <option value={option.id} selected={currentId === option.id}>{option.name}</option>
          {/each}
        </select>
      </label>
    {/if}

    <label class="v2-field">
      <span class="v2-label">{m.work_tasks_assign_to()}</span>
      <select
        class="v2-input"
        name="assigned_to"
        multiple
        size={Math.min(data.owners.length || 1, 5)}
      >
        {#each data.owners as person (person.id)}
          <option value={person.id} selected={data.task.assigned_ids.includes(person.id)}>
            {person.name}
          </option>
        {/each}
      </select>
      <span class="v2-sub" style="font-size:11.5px">
        {m.work_tasks_assignment_edit_hint()}
      </span>
    </label>

    <label class="v2-field">
      <span class="v2-label">{m.work_tasks_note()}</span>
      <textarea class="v2-input" name="description" rows="4">{values.description ?? ''}</textarea>
    </label>

    <RecordFieldInputs
      fields={data.customFields ?? []}
      typed={form?.values?.custom_fields}
      errors={form?.fieldErrors}
      heading={m.common_details()}
    />

    <div style="display:flex;gap:9px;margin-top:6px">
      <button class="v2-btn v2-btn-primary" type="submit">{m.common_save()}</button>
      <a class="v2-btn" href={resolve(`tasks/${data.task.id}`)}>{m.common_cancel()}</a>
    </div>
  </form>
</div>
