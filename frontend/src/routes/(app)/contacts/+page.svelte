<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import FilterBar from '#lib/v2/components/FilterBar.svelte';
  import Avatar from '#lib/v2/components/Avatar.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import { count, relativeDays } from '#lib/v2/format.js';
  import ContactImportDrawer from '#lib/components/contacts/ContactImportDrawer.svelte';
  import { Download, Users, PhoneOff, Plus, Upload } from '@lucide/svelte';
  import { isOn } from '#lib/v2/modules.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  let contacts = $derived(data.contacts);
  let leadsOn = $derived(isOn(data.modules, 'leads'));
  let totals = $derived(data.totals);
  let importOpen = $state(false);
</script>

<PageHeader title={m.nav_contacts()}>
  {#snippet sub()}
    {#each messageParts(({ count }) => m.crm_contacts_people_count( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(totals.count)}</span>
      {/if}
    {/each}
    {#if !data.includeInactive && totals.inactive}
      · {#each messageParts(({ count }) => m.crm_contacts_hidden_count( { count } ), 'count') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else}<span class="v2-num">{count(totals.inactive)}</span>
        {/if}
      {/each}
    {/if}
    {#if totals.do_not_call}
      · {#each messageParts(({ count }) => m.crm_contacts_do_not_call_count( { count } ), 'count') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else}<span class="v2-num">{count(totals.do_not_call)}</span>
        {/if}
      {/each}
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if data.includeInactive}
      <a class="v2-btn" href={resolve('contacts')}>{m.crm_contacts_hide_inactive()}</a>
    {:else}
      <a class="v2-btn" href={resolve('contacts?inactive=1')}>{m.crm_contacts_show_inactive()}</a>
    {/if}
    <button class="v2-btn" onclick={() => (importOpen = true)}
      ><Upload />{m.crm_contacts_import()}</button
    >
    <!-- The page's own query string: the export rebuilds the same API query
         from it, so the file holds every row this list would page through. -->
    <a
      class="v2-btn"
      href="{resolve('api/contacts/export')}?{page.url.searchParams}"
      data-sveltekit-reload
    >
      <Download />{m.crm_contacts_export()}
    </a>
    <a class="v2-btn v2-btn-primary" href={resolve('contacts/new')}
      ><Plus />{m.crm_contacts_new_contact()}</a
    >
  {/snippet}
</PageHeader>

<FilterBar
  page="contacts"
  url={page.url}
  people={data.people}
  tags={data.tags}
  meId={data.meId}
  saved={data.savedViews}
  meta={m.crm_contacts_most_recently_added_first()}
/>

<div class="v2-scroll">
  {#if contacts.length === 0}
    <EmptyState
      title={m.crm_contacts_no_contacts_yet()}
      body={leadsOn ? m.crm_contacts_empty_body_with_leads() : m.crm_contacts_empty_body()}
    >
      {#snippet icon()}<Users size={21} />{/snippet}
      {#snippet actions()}
        <a class="v2-btn v2-btn-primary" href={resolve('contacts/new')}
          >{m.crm_contacts_new_contact()}</a
        >
        <button class="v2-btn" onclick={() => (importOpen = true)}>{m.crm_contacts_import()}</button
        >
        {#if leadsOn}
          <a class="v2-btn" href={resolve('leads')}>{m.crm_contacts_go_to_leads()}</a>
        {/if}
      {/snippet}
    </EmptyState>
  {:else}
    <div class="v2-table-wrap">
      <table class="v2-table">
        <thead>
          <tr>
            <th>{m.common_name()}</th>
            <th>{m.common_account()}</th>
            <th>{m.crm_contacts_reachable_on()}</th>
            <th>{m.activity_kind_email()}</th>
            <th data-m="hide">{m.filters_owner()}</th>
            <th class="v2-r">{m.crm_contacts_updated()}</th>
          </tr>
        </thead>
        <tbody>
          {#each contacts as c (c.id)}
            <tr>
              <td>
                <a
                  class="v2-row-link"
                  href={resolve(`contacts/${c.id}`)}
                  style="display:flex;align-items:center;gap:9px"
                >
                  <Avatar name={c.name} size={26} />
                  <span>
                    <span class="v2-table-primary">{c.name}</span>
                    <span class="v2-table-secondary" style="display:block">
                      {c.title || m.crm_contacts_no_title_recorded()}
                    </span>
                  </span>
                </a>
              </td>
              <td>
                <!--
                  The linked account, not the typed-in company name.
                  `organization` is free text and routinely names a different
                  company from the account this person is attached to, so it
                  appears only where there is no link to show, and says so.
                -->
                {#if c.account}
                  <a href={resolve(`accounts/${c.account.id}`)} style="color:inherit"
                    >{c.account.name}</a
                  >
                  {#if c.other_accounts.length}
                    <span class="v2-sub" style="font-size:11px">+{c.other_accounts.length}</span>
                  {/if}
                {:else if c.organization}
                  <span class="v2-muted" title={m.crm_contacts_typed_in_not_linked_to_an_account()}>
                    {c.organization}
                  </span>
                {:else}
                  <span class="v2-muted">—</span>
                {/if}
              </td>
              <td>
                <!--
                  Two different facts, so two different marks. "Do not call" is
                  a rule about how you may contact this person; inactive is a
                  fact about whether they still work there.
                -->
                <span style="display:inline-flex;gap:6px;align-items:center">
                  {#if c.do_not_call}
                    <Pill tone="rust"><PhoneOff size={11} />{m.crm_contacts_do_not_call()}</Pill>
                  {:else if c.phone}
                    <span class="v2-num" style="font-size:12px">{c.phone}</span>
                  {:else}
                    <span class="v2-muted">{m.crm_contacts_no_phone()}</span>
                  {/if}
                  {#if !c.is_active}
                    <Pill tone="slate">{m.crm_contacts_inactive()}</Pill>
                  {/if}
                </span>
              </td>
              <td>
                {#if c.email}
                  <a href="mailto:{c.email}" style="color:inherit">{c.email}</a>
                {:else}
                  <span class="v2-muted">{m.crm_contacts_no_email()}</span>
                {/if}
              </td>
              <td data-m="hide">{c.owner ?? m.crm_contacts_unassigned()}</td>
              <td class="v2-r v2-muted">
                <!--
                  When the record was last edited, which is all the CRM knows.
                  The mock sorted and coloured this column by `last_activity_at`,
                  when somebody last spoke to this person. Nothing stores that.
                -->
                {c.updated_at ? relativeDays(c.updated_at) : '—'}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="v2-sub v2-pad" style="font-size:12px;padding-bottom:24px">
      {#each messageParts(({ shown, total }) => m.crm_contacts_shown_count( { shown, total } ), 'shown', 'total') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else if part.slot === 'shown'}<span class="v2-num">{contacts.length}</span>
        {:else}<span class="v2-num">{count(totals.count)}</span>
        {/if}
      {/each}
    </p>
  {/if}
</div>

<ContactImportDrawer bind:open={importOpen} />
