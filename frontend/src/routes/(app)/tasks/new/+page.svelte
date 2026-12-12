<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  /**
   * A new task.
   *
   * "Attached to" is one question, not four. The model allows exactly one
   * parent and now enforces it on every path, so a form with four separate
   * pickers would let somebody fill two and learn about the rule from a 400.
   * Pick the kind, then pick the record.
   */
  import RecordFieldInputs from '#lib/v2/components/RecordFieldInputs.svelte';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import { ChevronRight } from '@lucide/svelte';
  import { isOn } from '#lib/v2/modules.js';
  import type { TaskValues } from '#lib/server/v2/tasks.js';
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
  let kinds = $derived(KINDS.filter((k) => !k.module || isOn(data.modules, k.module)));

  let values: Partial<TaskValues> = $derived(form?.values ?? data.prefill ?? {});
  let kind = $state(untrack(() => form?.values?.parent_kind ?? data.prefill?.parent_kind ?? ''));
  let options = $derived(kind ? (data.parents[kind] ?? []) : []);
</script>

<PageHeader title={m.nav_new_task()} record center width="62ch">
  {#snippet crumb()}
    <a href={resolve('tasks')}>{m.nav_tasks()}</a>
    <ChevronRight size={12} />
    <span>{m.work_tasks_new()}</span>
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <form
    method="POST"
    action="?/create"
    use:enhance
    class="v2-pad"
    style="padding-top:18px;padding-bottom:36px;max-width:62ch;margin-left:auto;margin-right:auto"
  >
    {#if form?.error}
      <p style="color:var(--v2-rust);font-size:12.5px;margin:0 0 14px" role="alert">{form.error}</p>
    {/if}

    <label class="v2-field">
      <span class="v2-label">{m.work_tasks_task()}</span>
      <input
        class="v2-input"
        name="title"
        required
        maxlength="200"
        value={values.title ?? ''}
        placeholder={m.work_tasks_task_title_example()}
      />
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
    <p class="v2-sub" style="font-size:11.5px;margin:-6px 0 16px">
      {m.work_tasks_no_due_date_form_hint()}
    </p>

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
            <option value={option.id} selected={values[kind] === option.id}>{option.name}</option>
          {/each}
        </select>
        {#if options.length === 0}
          <span class="v2-sub" style="font-size:11.5px">{m.work_tasks_parent_options_empty()}</span>
        {/if}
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
          <option value={person.id}>{person.name}</option>
        {/each}
      </select>
      <span class="v2-sub" style="font-size:11.5px">
        {m.work_tasks_assignment_create_hint()}
      </span>
    </label>

    <label class="v2-field">
      <span class="v2-label">{m.work_tasks_note()}</span>
      <textarea
        class="v2-input"
        name="description"
        rows="4"
        placeholder={m.work_tasks_note_placeholder()}>{values.description ?? ''}</textarea
      >
    </label>

    <RecordFieldInputs
      fields={data.customFields ?? []}
      typed={form?.values?.custom_fields}
      errors={form?.fieldErrors}
      heading={m.common_details()}
    />

    <div style="display:flex;gap:9px;margin-top:6px">
      <button class="v2-btn v2-btn-primary" type="submit">{m.work_tasks_create_task()}</button>
      <a class="v2-btn" href={resolve('tasks')}>{m.common_cancel()}</a>
    </div>
  </form>
</div>
