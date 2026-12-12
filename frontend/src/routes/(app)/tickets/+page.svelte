<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import {
    CASE_STATUS_LABEL,
    CASE_PRIORITY_LABEL,
    CASE_TYPE_LABEL,
    PRIORITY_TONE,
    CASE_STATUS_TONE
  } from '#lib/v2/enums.js';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { refreshAll } from '$app/navigation';
  import { SvelteSet } from 'svelte/reactivity';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SectionTabs from '#lib/v2/components/SectionTabs.svelte';
  import FilterBar from '#lib/v2/components/FilterBar.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import Avatar from '#lib/v2/components/Avatar.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import BulkActionBar from '#lib/v2/components/BulkActionBar.svelte';
  import { count, shortAge } from '#lib/v2/format.js';
  import TicketImportDrawer from '#lib/components/tickets/TicketImportDrawer.svelte';
  import { Download, Plus, LifeBuoy, Upload } from '@lucide/svelte';
  import { isOn, labelOf } from '#lib/v2/modules.js';
  import type { PageData, PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let tickets = $derived(data.tickets);
  let totals = $derived(data.totals);

  // Bulk selection: loaded rows only, never the whole filtered set. SvelteSet
  // is reactive on mutation, so add/delete/clear below re-render without
  // reassigning the whole set.
  let selected = new SvelteSet<string>();
  let banner = $state('');
  let importOpen = $state(false);

  function toggle(id: string) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
  }
  function toggleAll() {
    if (selected.size === tickets.length) {
      selected.clear();
    } else {
      selected.clear();
      for (const t of tickets) selected.add(t.id);
    }
  }
  function summaryText(kind: 'update' | 'delete', s: Record<string, number>) {
    const parts = [
      kind === 'delete'
        ? m.support_tickets_bulk_deleted({ count: s.deleted })
        : m.support_tickets_bulk_updated({ count: s.updated })
    ];
    if (s.no_access) parts.push(m.support_tickets_bulk_no_access({ count: s.no_access }));
    if (s.approval_required)
      parts.push(m.support_tickets_bulk_need_approval({ count: s.approval_required }));
    if (s.merged) parts.push(m.support_tickets_bulk_merged({ count: s.merged }));
    if (s.invalid) parts.push(m.support_tickets_bulk_invalid({ count: s.invalid }));
    return parts.join(' · ');
  }

  /**
   * How the first-reply clock stands.
   *
   * The deadline arrives from the server, where it is walked through the org's
   * business calendar and pushed forward by any time the ticket spent waiting
   * on the customer. Recomputing it here from `opened_at + hours`, which is
   * what the mock did, would put a second, quietly different answer on the
   * same screen.
   *
   * A progress bar only means something while there is still time on the
   * clock. Past the deadline a bar pinned at 100% says nothing about how bad
   * it is, so we stop drawing one and say how far over it went instead.
   */
  function responsePressure(t: PageData['tickets'][number]): {
    state: 'met' | 'none' | 'breached' | 'running';
    label: string;
    tone: keyof typeof TONE_VAR;
    pct?: number;
  } {
    if (t.first_response_at) {
      const took =
        (new Date(t.first_response_at).getTime() - new Date(t.opened_at).getTime()) / 6e4;
      return {
        state: 'met',
        label: m.support_tickets_sla_met({ duration: fmtMins(took) }),
        tone: 'moss'
      };
    }
    if (!t.first_response_deadline) {
      return { state: 'none', label: m.support_tickets_no_target(), tone: 'slate' };
    }
    const now = Date.now();
    const opened = new Date(t.opened_at).getTime();
    const due = new Date(t.first_response_deadline).getTime();
    if (now >= due) {
      return {
        state: 'breached',
        label: m.support_tickets_sla_over({ duration: fmtMins((now - due) / 6e4) }),
        tone: 'rust'
      };
    }
    const pct = Math.max(0, Math.min(100, Math.round(((now - opened) / (due - opened)) * 100)));
    return {
      state: 'running',
      pct,
      label: m.support_tickets_sla_left({ duration: fmtMins((due - now) / 6e4) }),
      tone: pct >= 75 ? 'rust' : pct >= 50 ? 'clay' : 'slate'
    };
  }

  function fmtMins(minutes: number) {
    const n = Math.max(0, Math.round(minutes));
    if (n < 60) return m.support_tickets_duration_minutes({ minutes: n });
    if (n < 1440) return m.support_tickets_duration_hours({ hours: Math.round(n / 60) });
    return m.support_tickets_duration_days({ days: Math.round(n / 1440) });
  }

  const TONE_VAR = {
    moss: 'var(--v2-moss)',
    rust: 'var(--v2-rust)',
    clay: 'var(--v2-clay)',
    slate: 'var(--v2-slate)'
  };
</script>

<PageHeader title={m.nav_tickets()}>
  {#snippet sub()}
    {#each messageParts(({ count }) => m.support_tickets_open_count( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(totals.open)}</span>
      {/if}
    {/each} ·
    {#each messageParts(({ count }) => m.support_tickets_urgent_count( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num" style="color:var(--v2-rust)">{totals.urgent}</span>
      {/if}
    {/each} ·
    <!-- Not "breaching today". A breach depends on the org's business calendar
         and is a per-row calculation; nobody having replied yet is a fact the
         queue can establish, and it is the one that decides what to open. -->
    {#each messageParts(({ count }) => m.support_tickets_without_reply_count( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(totals.awaiting_reply)}</span>
      {/if}
    {/each}
  {/snippet}
  {#snippet actions()}
    <a class="v2-btn" href={resolve('tickets/board')}>{m.support_tickets_board()}</a>
    <button class="v2-btn" onclick={() => (importOpen = true)}
      ><Upload />{m.support_tickets_import()}</button
    >
    <!-- The page's own query string: the export rebuilds the same API query
         from it, so the file holds every row this list would page through. -->
    <a
      class="v2-btn"
      href="{resolve('api/tickets/export')}?{page.url.searchParams}"
      data-sveltekit-reload
    >
      <Download />{m.support_tickets_export()}
    </a>
    <a class="v2-btn v2-btn-primary" href={resolve('tickets/new')}><Plus />{m.nav_new_ticket()}</a>
  {/snippet}
</PageHeader>

{#if page.url.search}
  <p class="v2-sub" style="font-size:11.5px;margin:8px 0 0">
    {m.support_tickets_these_numbers_describe_the_filtered_queue()}
  </p>
{/if}

<!-- Approvals and Analytics were buttons in this header that went nowhere.
     They are sibling pages, so they belong in a tab strip that also tells you
     which one you are on. -->
<SectionTabs set="tickets" />

{#if banner}
  <p class="v2-sub" style="font-size:12px;margin:8px 0 0">{banner}</p>
{/if}
{#if selected.size > 0}
  <BulkActionBar
    ids={[...selected]}
    people={data.people}
    tags={data.tags}
    onclear={() => selected.clear()}
    ondone={async () => {
      // The form action returned; show its summary (or why the API refused
      // the batch), refresh, clear selection.
      const r = form;
      if (r?.ok) banner = summaryText(r.kind, r.summary);
      else if (r?.message) banner = r.message;
      selected.clear();
      await refreshAll();
    }}
  />
{/if}

<FilterBar
  page="tickets"
  url={page.url}
  people={data.people}
  tags={data.tags}
  meId={data.meId}
  saved={data.savedViews}
  meta={m.support_tickets_first_reply_targets_come_from_each_tickets()}
/>

<div class="v2-scroll">
  {#if tickets.length === 0}
    <!-- An empty queue is good news, so it does not read like a failure. -->
    <EmptyState
      title={data.showAll
        ? m.support_tickets_no_tickets_here_yet()
        : m.support_tickets_the_queue_is_clear()}
      body={data.showAll
        ? m.support_tickets_nothing_has_been_raised_in_this_workspace()
        : m.support_tickets_nothing_is_waiting_on_your_team_right()}
    >
      {#snippet icon()}<LifeBuoy size={21} />{/snippet}
      {#snippet actions()}
        <a class="v2-btn v2-btn-primary" href={resolve('tickets/new')}>{m.nav_new_ticket()}</a>
        {#if !data.showAll}
          <a class="v2-btn" href={resolve('tickets?all=1')}>{m.support_tickets_show_closed_too()}</a
          >
        {/if}
        {#if isOn(data.modules, 'knowledge_base')}
          <a class="v2-btn" href={resolve('solutions')}>{labelOf(data.modules, 'knowledge_base')}</a
          >
        {/if}
      {/snippet}
    </EmptyState>
  {:else}
    <div class="v2-table-wrap">
      <table class="v2-table">
        <thead>
          <tr>
            <th style="width:34px">
              <input
                type="checkbox"
                aria-label={m.support_tickets_select_all_loaded()}
                checked={tickets.length > 0 && selected.size === tickets.length}
                onchange={toggleAll}
              />
            </th>
            <th>{m.support_tickets_subject()}</th>
            <th>{m.common_priority()}</th>
            <th>{m.common_status()}</th>
            <th>{m.support_tickets_type()}</th>
            <th>{m.common_account()}</th>
            <th>{m.support_tickets_assignee()}</th>
            <th class="v2-r">{m.support_tickets_age()}</th>
            <th style="width:130px">{m.support_tickets_first_reply()}</th>
          </tr>
        </thead>
        <tbody>
          {#each tickets as t (t.id)}
            {@const p = responsePressure(t)}
            <tr>
              <td data-m="lead">
                <input
                  type="checkbox"
                  aria-label={m.support_tickets_select_ticket()}
                  checked={selected.has(t.id)}
                  onchange={() => toggle(t.id)}
                />
              </td>
              <td data-m="title">
                <a class="v2-row-link" href={resolve(`tickets/${t.id}`)}>
                  <span class="v2-table-primary">{t.name}</span>
                </a>
              </td>
              <td
                ><Pill tone={PRIORITY_TONE[t.priority]}
                  >{CASE_PRIORITY_LABEL[t.priority] ?? t.priority}</Pill
                ></td
              >
              <td data-m="tag"
                ><Pill tone={CASE_STATUS_TONE[t.status]}
                  >{CASE_STATUS_LABEL[t.status] ?? t.status}</Pill
                ></td
              >
              <!-- Nullable on the model and null on plenty of rows, so it says
                   so rather than printing an empty cell. -->
              <td class="v2-muted" data-m="hide" style="font-size:12.5px">
                {t.case_type ? (CASE_TYPE_LABEL[t.case_type] ?? t.case_type) : '—'}
              </td>
              <td class="v2-muted" style="font-size:12.5px">
                {#if t.account}
                  <a class="v2-row-link" href={resolve(`accounts/${t.account.id}`)}
                    >{t.account.name}</a
                  >
                {:else}
                  {m.support_tickets_no_account()}
                {/if}
              </td>
              <td data-m="hide">
                {#if t.assignee}
                  <Avatar name={t.assignee} size={22} />
                {:else}
                  <span class="v2-muted" style="font-size:12.5px"
                    >{m.support_tickets_unassigned()}</span
                  >
                {/if}
              </td>
              <td class="v2-r v2-num v2-muted" data-m="meta">{shortAge(t.opened_at)}</td>
              <!-- Kept on a phone, unlike the other trailing columns: a running
                   first-reply clock is the one thing in this queue that decides
                   what to open next. It takes its own line so the meter has a
                   width to fill. -->
              <td data-m="bar">
                {#if p.state === 'running'}
                  <div style="display:flex;align-items:center;gap:8px">
                    <span
                      style="flex:1;height:4px;border-radius:3px;background:var(--v2-line);overflow:hidden;display:block"
                    >
                      <i
                        style="display:block;height:100%;width:{p.pct}%;background:{TONE_VAR[
                          p.tone
                        ]}"
                      ></i>
                    </span>
                    <span class="v2-num" style="font-size:11px;color:{TONE_VAR[p.tone]}"
                      >{p.label}</span
                    >
                  </div>
                {:else}
                  <span class="v2-num" style="font-size:11.5px;color:{TONE_VAR[p.tone]}"
                    >{p.label}</span
                  >
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="v2-sub v2-pad" style="font-size:12px;padding-bottom:24px">
      {#each messageParts(({ shown, total }) => m.support_tickets_list_shown_count( { shown, total } ), 'shown', 'total') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else if part.slot === 'shown'}<span class="v2-num">{tickets.length}</span>
        {:else}<span class="v2-num">{count(totals.count)}</span>
        {/if}
      {/each}
      {#if !data.showAll}
        · <a href={resolve('tickets?all=1')} style="color:inherit"
          >{m.support_tickets_include_closed()}</a
        >
      {:else}
        · <a href={resolve('tickets')} style="color:inherit">{m.support_tickets_open_only()}</a>
      {/if}
    </p>
  {/if}
</div>

<TicketImportDrawer bind:open={importOpen} />
