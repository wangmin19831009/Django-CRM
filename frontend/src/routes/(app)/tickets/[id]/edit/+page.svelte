<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { CASE_STATUS_LABEL, CASE_PRIORITY_LABEL, CASE_TYPE_LABEL } from '#lib/v2/enums.js';
  import { resolve } from '$app/paths';
  /**
   * Editing a ticket.
   *
   * Two things this form deliberately does not offer, and says so rather than
   * showing a control that quietly does nothing:
   *
   * - **Account.** `CaseCreateSerializer` marks `account` read-only as soon as
   *   there is an instance, so a select here would be ignored by the API.
   * - **Teams and tags.** They are many-to-many and this form has no editor for
   *   them; the save is a PATCH, which leaves any relation it does not mention
   *   alone. The counts are shown so it is clear what is being preserved.
   */
  import { tick, untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import RecordFieldInputs from '#lib/v2/components/RecordFieldInputs.svelte';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import { ChevronRight, TriangleAlert } from '@lucide/svelte';
  import type { PageProps, SubmitFunction } from './$types';

  let { data, form: result }: PageProps = $props();

  let ticket = $derived(data.ticket);

  // `untrack` so a re-render after a failed save does not throw away what the
  // person typed; `result.values` is the server's echo of the same fields.
  let form = $state(
    untrack(() => ({
      ...data.form,
      ...(result?.values ?? {})
    }))
  );
  let contacts = $state(untrack(() => [...(data.form.contacts ?? [])]));
  let touched = $state<Record<string, boolean>>({});
  let submitted = $state(false);

  let errors = $derived.by(() => {
    const e: Record<string, string> = {};
    const name = (form.name ?? '').trim();
    if (!name) e.name = m.support_tickets_a_ticket_needs_a_subject();
    else if (name.length > 64) e.name = m.support_tickets_subject_limit({ length: name.length });

    return e;
  });

  let valid = $derived(Object.keys(errors).length === 0);
  const show = (field: string) => (touched[field] || submitted) && errors[field];

  const check: SubmitFunction = async ({ cancel }) => {
    submitted = true;
    if (!valid) {
      cancel();
      await tick();
      const first: HTMLElement | null = document.querySelector('[aria-invalid="true"]');
      first?.focus();
    }
  };
</script>

<PageHeader title={m.support_tickets_edit_ticket()} center>
  {#snippet crumb()}
    <a href={resolve('tickets')}>{m.nav_tickets()}</a>
    <ChevronRight size={12} />
    <a href={resolve(`tickets/${ticket.id}`)}>{ticket.name}</a>
  {/snippet}
</PageHeader>

<div class="v2-scroll v2-pad" style="padding-top:18px">
  <form class="v2-form" method="POST" action="?/save" use:enhance={check} novalidate>
    {#if result?.error}
      <div
        class="v2-next"
        style="background:color-mix(in srgb, var(--v2-rust) 9%, transparent);border-color:color-mix(in srgb, var(--v2-rust) 28%, transparent);margin-bottom:18px"
        role="alert"
      >
        <TriangleAlert size={17} style="color:var(--v2-rust);flex:none" />
        <div class="v2-next-body">
          <div style="font-weight:600">{m.support_tickets_the_server_refused_this_change()}</div>
          <div class="v2-sub" style="margin-top:2px">{result.error}</div>
        </div>
      </div>
    {/if}

    <div class="v2-field">
      <label for="f-name">{m.support_tickets_subject()}</label>
      <input
        id="f-name"
        name="name"
        class="v2-input"
        bind:value={form.name}
        onblur={() => (touched.name = true)}
        aria-invalid={show('name') ? 'true' : undefined}
      />
      {#if show('name')}<p class="v2-error">{errors.name}</p>{/if}
    </div>

    <div class="triple">
      <div class="v2-field">
        <label for="f-status">{m.common_status()}</label>
        <select id="f-status" name="status" class="v2-input" bind:value={form.status}>
          {#each data.statuses as s (s.value)}
            <option value={s.value}>{CASE_STATUS_LABEL[s.value] ?? s.label}</option>
          {/each}
        </select>
      </div>
      <div class="v2-field">
        <label for="f-priority">{m.common_priority()}</label>
        <select id="f-priority" name="priority" class="v2-input" bind:value={form.priority}>
          {#each data.priorities as p (p.value)}
            <option value={p.value}>{CASE_PRIORITY_LABEL[p.value] ?? p.label}</option>
          {/each}
        </select>
      </div>
      <div class="v2-field">
        <label for="f-type">{m.support_tickets_type()}</label>
        <select id="f-type" name="case_type" class="v2-input" bind:value={form.case_type}>
          <option value="">{m.common_not_set()}</option>
          {#each data.caseTypes as t (t.value)}
            <option value={t.value}>{CASE_TYPE_LABEL[t.value] ?? t.label}</option>
          {/each}
        </select>
      </div>
    </div>

    <div class="pair">
      <div class="v2-field">
        <label for="f-closed">{m.support_tickets_closed_on()}</label>
        <input
          id="f-closed"
          name="closed_on"
          class="v2-input"
          type="date"
          bind:value={form.closed_on}
          aria-describedby="f-closed-hint"
        />
        <!-- Empty is sent as nothing at all (see `toBody`): the API dates a
             close itself, and a date already saved is left alone. -->
        <p class="v2-hint" id="f-closed-hint">
          {#if data.form.closed_on}
            {m.support_tickets_left_empty_the_saved_date_is_kept()}
          {:else}
            {m.support_tickets_optional_left_empty_a_close_is_dated()}
          {/if}
        </p>
      </div>
      <div class="v2-field">
        <label for="f-owner">{m.support_tickets_assignee()}</label>
        <select id="f-owner" name="assigned_to" class="v2-input" bind:value={form.assigned_to}>
          <option value="">{m.support_tickets_nobody()}</option>
          {#each data.owners as o (o.id)}
            <option value={o.id}>{o.name}</option>
          {/each}
        </select>
        <!--
          Only sent when it changed. `assigned_to` is many-to-many and this is a
          single select, so an unconditional submit would rewrite the whole list
          from one value and drop every co-assignee.
        -->
        <input type="hidden" name="assigned_to_original" value={data.form.assigned_to} />
        {#if data.server.assignee_count > 1}
          <p class="v2-hint">
            {#each messageParts(({ count }) => m.support_tickets_edit_assignee_total( { count } ), 'count') as part, position (position)}
              {#if typeof part === 'string'}{part}
              {:else}<span class="v2-num">{data.server.assignee_count}</span>
              {/if}
            {/each}
            {m.support_tickets_edit_replace_assignees()}
          </p>
        {/if}
      </div>
    </div>

    <div class="v2-field">
      <label for="f-contacts">{m.support_tickets_people_affected()}</label>
      <select
        id="f-contacts"
        name="contacts"
        class="v2-input"
        multiple
        size="4"
        bind:value={contacts}
      >
        {#each data.contacts as c (c.id)}
          <option value={c.id}>{c.name}</option>
        {/each}
      </select>
      <!--
        A multi-select with nothing chosen submits nothing at all, which is
        indistinguishable from a field this form does not own. This marker is
        what makes "remove the last person" expressible.
      -->
      <input type="hidden" name="contacts_present" value="1" />
      <p class="v2-hint">{m.support_tickets_hold_ctrl_or_cmd_to_pick_more()}</p>
    </div>

    <div class="v2-field">
      <label for="f-desc">{m.support_tickets_what_happened()}</label>
      <textarea
        id="f-desc"
        name="description"
        class="v2-input"
        rows="4"
        bind:value={form.description}></textarea>
    </div>

    <p class="v2-sub" style="font-size:12px;margin:6px 0 0">
      {#if data.server.account}
        {#each messageParts(({ account }) => m.support_tickets_edit_account_locked( { account } ), 'account') as part, position (position)}
          {#if typeof part === 'string'}{part}
          {:else}<a href={resolve(`accounts/${data.server.account.id}`)}
              >{data.server.account.name}</a
            >
          {/if}
        {/each}
      {:else}
        {m.support_tickets_not_linked_to_an_account_and_that()}
      {/if}
      {#if data.server.team_count || data.server.tag_count}
        {#each messageParts(({ teams, tags }) => m.support_tickets_edit_teams_tags_locked( { teams, tags } ), 'teams', 'tags') as part, position (position)}
          {#if typeof part === 'string'}{part}
          {:else if part.slot === 'teams'}<span class="v2-num">{data.server.team_count}</span>
          {:else}<span class="v2-num">{data.server.tag_count}</span>
          {/if}
        {/each}
      {/if}
    </p>

    <RecordFieldInputs
      fields={data.customFields ?? []}
      typed={result?.values?.custom_fields}
      errors={result?.fieldErrors}
      heading={m.common_details()}
    />

    <div class="actions">
      <button class="v2-btn v2-btn-primary" type="submit">{m.support_tickets_save_ticket()}</button>
      <a class="v2-btn" href={resolve(`tickets/${ticket.id}`)}>{m.common_cancel()}</a>
    </div>
  </form>
</div>

<style>
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .triple {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 14px;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-top: 22px;
    padding-bottom: 40px;
  }
  @media (max-width: 720px) {
    .pair,
    .triple {
      grid-template-columns: 1fr;
    }
  }
</style>
