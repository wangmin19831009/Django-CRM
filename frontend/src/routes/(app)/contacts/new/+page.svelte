<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { resolve } from '$app/paths';
  /**
   * Adding a person.
   *
   * Deliberately shorter than the edit form. Everything optional is left off
   * until there is a record to hang it on: address, LinkedIn, notes and the
   * inactive flag are all on the edit page, and a new contact is by definition
   * somebody who still works there.
   *
   * `?account=<id>` preselects the company, so "add somebody at this account"
   * arrives with the account already chosen.
   */
  import { tick, untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import RecordFieldInputs from '#lib/v2/components/RecordFieldInputs.svelte';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import DuplicateNotice from '#lib/v2/components/DuplicateNotice.svelte';
  import { ChevronRight, TriangleAlert } from '@lucide/svelte';
  import type { PageProps, SubmitFunction } from './$types';

  let { data, form: result }: PageProps = $props();

  // `untrack` so a re-render after a failed save does not throw away what the
  // person typed; `result.values` is the server's echo of the same fields.
  let form = $state(
    untrack(() => ({
      first_name: '',
      last_name: '',
      email: '',
      phone: '',
      title: '',
      department: '',
      organization: '',
      account: data.defaults.account ?? '',
      assigned_to: '',
      do_not_call: false,
      ...(result?.values ?? {})
    }))
  );
  let touched = $state<Record<string, boolean>>({});
  let submitted = $state(false);

  let errors = $derived.by(() => {
    const e: Record<string, string> = {};
    if (!form.first_name.trim()) e.first_name = m.crm_contacts_first_name_required();
    if (!form.last_name.trim()) e.last_name = m.crm_contacts_last_name_required();

    if (form.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email))
      e.email = m.crm_contacts_email_invalid();

    // The exact regex from `flexible_phone_validator`. Extensions like "x123"
    // are rejected by the model, so they are caught at the field rather than
    // as an opaque whole-form refusal after the save.
    if (form.phone && !/^[\d\s\-()+.]{7,25}$/.test(form.phone))
      e.phone = m.crm_contacts_phone_format();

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

  let chosenAccount = $derived(data.accounts.find((a) => a.id === form.account) ?? null);
</script>

<PageHeader title={m.crm_contacts_new_contact()} center>
  {#snippet crumb()}
    <a href={resolve('contacts')}>{m.nav_contacts()}</a>
    <ChevronRight size={12} />
    <span>{m.crm_contacts_new()}</span>
  {/snippet}
  {#snippet sub()}
    {m.crm_contacts_new_intro()}
  {/snippet}
</PageHeader>

<div class="v2-scroll v2-pad" style="padding-top:18px">
  <form class="v2-form" method="POST" action="?/create" use:enhance={check} novalidate>
    {#if result?.error}
      <div
        class="v2-next"
        style="background:color-mix(in srgb, var(--v2-rust) 9%, transparent);border-color:color-mix(in srgb, var(--v2-rust) 28%, transparent);margin-bottom:18px"
        role="alert"
      >
        <TriangleAlert size={17} style="color:var(--v2-rust);flex:none" />
        <div class="v2-next-body">
          <div style="font-weight:600">{m.crm_contacts_the_server_refused_this_contact()}</div>
          <div class="v2-sub" style="margin-top:2px">{result.error}</div>
        </div>
      </div>
    {/if}

    {#if submitted && !valid}
      <div
        class="v2-next"
        style="background:color-mix(in srgb, var(--v2-rust) 9%, transparent);border-color:color-mix(in srgb, var(--v2-rust) 28%, transparent);margin-bottom:18px"
        role="alert"
      >
        <TriangleAlert size={17} style="color:var(--v2-rust);flex:none" />
        <div class="v2-next-body">
          <div style="font-weight:600">
            {m.crm_contacts_fields_needing_attention({ count: Object.keys(errors).length })}
          </div>
          <div class="v2-sub" style="margin-top:2px">
            {m.crm_contacts_nothing_has_been_created()}
          </div>
        </div>
      </div>
    {/if}

    <div class="pair">
      <div class="v2-field">
        <label for="f-first">{m.crm_contacts_first_name()}</label>
        <input
          id="f-first"
          name="first_name"
          class="v2-input"
          bind:value={form.first_name}
          onblur={() => (touched.first_name = true)}
          aria-invalid={show('first_name') ? 'true' : undefined}
        />
        {#if show('first_name')}<p class="v2-error">{errors.first_name}</p>{/if}
      </div>
      <div class="v2-field">
        <label for="f-last">{m.crm_contacts_last_name()}</label>
        <input
          id="f-last"
          name="last_name"
          class="v2-input"
          bind:value={form.last_name}
          onblur={() => (touched.last_name = true)}
          aria-invalid={show('last_name') ? 'true' : undefined}
        />
        {#if show('last_name')}<p class="v2-error">{errors.last_name}</p>{/if}
      </div>
    </div>

    <div class="pair">
      <div class="v2-field">
        <label for="f-email">{m.activity_kind_email()}</label>
        <input
          id="f-email"
          name="email"
          class="v2-input"
          type="email"
          bind:value={form.email}
          onblur={() => (touched.email = true)}
          aria-invalid={show('email') ? 'true' : undefined}
        />
        {#if show('email')}
          <p class="v2-error">{errors.email}</p>
        {:else}
          <p class="v2-hint">{m.crm_contacts_unique_ignoring_case_hint()}</p>
        {/if}
      </div>
      <div class="v2-field">
        <label for="f-phone">{m.merge_field_phone()}</label>
        <input
          id="f-phone"
          name="phone"
          class="v2-input"
          bind:value={form.phone}
          onblur={() => (touched.phone = true)}
          aria-invalid={show('phone') ? 'true' : undefined}
        />
        {#if show('phone')}<p class="v2-error">{errors.phone}</p>{/if}
      </div>
    </div>

    <div class="pair">
      <div class="v2-field">
        <label for="f-title">{m.merge_field_job_title()}</label>
        <input id="f-title" name="title" class="v2-input" bind:value={form.title} />
      </div>
      <div class="v2-field">
        <label for="f-dept">{m.crm_contacts_department()}</label>
        <input id="f-dept" name="department" class="v2-input" bind:value={form.department} />
      </div>
    </div>

    <div class="pair">
      <div class="v2-field">
        <label for="f-account">{m.common_account()}</label>
        <select id="f-account" name="account" class="v2-input" bind:value={form.account}>
          <option value="">{m.crm_contacts_not_linked()}</option>
          {#each data.accounts as a (a.id)}
            <option value={a.id}>{a.name}</option>
          {/each}
        </select>
        {#if chosenAccount}
          <p class="v2-hint">{m.crm_contacts_add_to_account({ account: chosenAccount.name })}</p>
        {:else if data.account_total > data.accounts.length}
          <p class="v2-hint">
            {#each messageParts(({ shown, total }) => m.crm_contacts_shown_accounts( { shown, total } ), 'shown', 'total') as part, position (position)}
              {#if typeof part === 'string'}{part}
              {:else if part.slot === 'shown'}<span class="v2-num">{data.accounts.length}</span>
              {:else}<span class="v2-num">{data.account_total}</span>
              {/if}
            {/each}
          </p>
        {:else}
          <p class="v2-hint">{m.crm_contacts_can_be_left_empty_and_set_later()}</p>
        {/if}
      </div>
      <div class="v2-field">
        <label for="f-owner">{m.filters_owner()}</label>
        <select id="f-owner" name="assigned_to" class="v2-input" bind:value={form.assigned_to}>
          <option value="">{m.crm_contacts_nobody()}</option>
          {#each data.owners as o (o.id)}
            <option value={o.id}>{o.name}</option>
          {/each}
        </select>
      </div>
    </div>

    <div class="v2-field">
      <label for="f-org">{m.crm_contacts_company_typed_in()}</label>
      <input id="f-org" name="organization" class="v2-input" bind:value={form.organization} />
      <p class="v2-hint">
        {m.crm_contacts_typed_company_hint()}
      </p>
    </div>

    <label class="flag">
      <input type="checkbox" name="do_not_call" bind:checked={form.do_not_call} />
      <span>
        <strong>{m.crm_contacts_do_not_call()}</strong>
        <span class="v2-sub">{m.crm_contacts_do_not_call_hint()}</span>
      </span>
    </label>

    <RecordFieldInputs
      fields={data.customFields ?? []}
      typed={result?.values?.custom_fields}
      errors={result?.fieldErrors}
      heading={m.common_details()}
    />

    <DuplicateNotice
      module="contacts"
      values={{
        email: form.email,
        phone: form.phone,
        first_name: form.first_name,
        last_name: form.last_name
      }}
    />

    <div class="actions">
      <button class="v2-btn v2-btn-primary" type="submit">{m.crm_contacts_create_contact()}</button>
      <a class="v2-btn" href={resolve('contacts')}>{m.common_cancel()}</a>
    </div>
  </form>
</div>

<style>
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .flag {
    display: flex;
    gap: 9px;
    align-items: flex-start;
    font-size: 13px;
    margin: 4px 0 18px;
  }
  .flag span {
    display: block;
  }
  .flag .v2-sub {
    display: block;
    font-size: 11.5px;
    margin-top: 2px;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-top: 22px;
    padding-bottom: 40px;
  }
  @media (max-width: 720px) {
    .pair {
      grid-template-columns: 1fr;
    }
  }
</style>
