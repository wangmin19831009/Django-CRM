<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SectionTabs from '#lib/v2/components/SectionTabs.svelte';
  import FilterBar from '#lib/v2/components/FilterBar.svelte';
  import StatCard from '#lib/v2/components/StatCard.svelte';
  import CurrencySwitch from '#lib/v2/components/CurrencySwitch.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import { money, count, shortDate, daysSince } from '#lib/v2/format.js';
  import { INVOICE_STATUS_TONE, invoiceStatusLabel } from '#lib/v2/enums.js';
  import { enhance } from '$app/forms';
  import { Download, Plus, Receipt } from '@lucide/svelte';
  import { isOn } from '#lib/v2/modules.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let invoices = $derived(data.invoices);
  let totals = $derived(data.totals);

  /**
   * The money is per currency: there are no exchange rates, so the header
   * shows one currency at a time with a switch when there are several. The
   * picked one, else the org's own, else the first one invoiced in.
   */
  let picked: string | null = $state(null);
  let cur = $derived(
    picked !== null && totals.currencies.includes(picked)
      ? picked
      : totals.currencies.includes(data.org.currency)
        ? data.org.currency
        : (totals.currencies[0] ?? data.org.currency)
  );
  let amounts = $derived(totals.byCurrency[cur] ?? totals.blank);

  /** Rows with a send in flight, so the button can show it is working. */
  let sending = $state<Record<string, boolean>>({});

  /**
   * Days past due, or days remaining. A settled invoice has no age, once it
   * is Paid or Cancelled the due date stops meaning anything, and showing
   * "4d late" against a paid invoice is just wrong.
   */
  const SETTLED = ['Paid', 'Cancelled'];

  type Dated = { status: string; due_date: string | null };

  function ageLabel(inv: Dated) {
    if (SETTLED.includes(inv.status)) return '—';
    const n = daysSince(inv.due_date);
    if (n === null) return '—';
    if (n > 0) return m.billing_invoice_age_late({ days: n });
    if (n === 0) return m.billing_invoice_age_today();
    return m.billing_invoice_age_remaining({ days: Math.abs(n) });
  }

  const isLate = (inv: Dated) =>
    !SETTLED.includes(inv.status) && inv.due_date && (daysSince(inv.due_date) ?? 0) > 0;
</script>

<PageHeader title={m.nav_invoices()}>
  {#snippet sub()}
    <!--
      These aggregates come from the API over the whole result set. v1 summed
      the loaded page, so a 50-row list showed pills adding up to 10.
    -->
    {#each messageParts(({ count }) => m.billing_invoice_total_count( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(totals.count)}</span>
      {/if}
    {/each} ·
    {#each messageParts(({ amount }) => m.billing_invoice_outstanding_total( { amount } ), 'amount') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{money(amounts.outstanding, cur)}</span>
      {/if}
    {/each}
  {/snippet}
  {#snippet actions()}
    <!-- The page's own query string: the export rebuilds the same API query
         from it, so the file holds every row this list would page through. -->
    <a
      class="v2-btn"
      href="{resolve('api/invoices/export')}?{page.url.searchParams}"
      data-sveltekit-reload
    >
      <Download />{m.billing_list_export()}
    </a>
    <a class="v2-btn v2-btn-primary" href={resolve('invoices/new')}
      ><Plus />{m.billing_invoice_new()}</a
    >
  {/snippet}
</PageHeader>

<!-- Estimates and Recurring were buttons in this header that went nowhere,
     while /invoices/estimates existed in v1 and was reachable only from a
     dropdown elsewhere. They are sibling pages; a tab strip says so. -->
<SectionTabs set="invoices" />

<div class="v2-pad" style="padding-top:16px;flex:none">
  <CurrencySwitch currencies={totals.currencies} current={cur} onpick={(c) => (picked = c)} />
  <div class="v2-stats">
    <StatCard
      label={m.enum_invoice_status_overdue()}
      value={money(amounts.overdue, cur)}
      tone="rust"
      detail={m.billing_invoice_overdue_detail()}
    />
    <StatCard
      label={m.billing_invoice_due_this_month()}
      value={money(amounts.due_this_month, cur)}
      tone="clay"
    />
    <StatCard
      label={m.billing_invoice_paid_this_quarter()}
      value={money(amounts.paid_this_quarter, cur)}
      tone="moss"
    />
    <StatCard
      label={m.enum_invoice_status_draft()}
      value={money(amounts.draft, cur)}
      tone="slate"
      detail={m.billing_invoice_draft_detail()}
    />
  </div>
</div>

<!-- No "filtered list" line here, unlike the other v2 list pages: the pills
     above come from `totals`, which the API deliberately computes over the
     whole role-scoped queryset regardless of the active filter (see the note
     on `listInvoices` in `#lib/server/v2/invoices.js`). Saying "these numbers
     describe the filtered list" would be false for this page. -->
<FilterBar
  page="invoices"
  url={page.url}
  people={data.people}
  accounts={data.accounts}
  meId={data.meId}
  saved={data.savedViews}
  meta={m.billing_invoice_sort()}
/>

{#if form?.error}
  <p class="v2-sub v2-pad" style="color:var(--v2-rust);font-size:12.5px;padding-top:10px">
    {form.error}
  </p>
{/if}

<div class="v2-scroll">
  {#if invoices.length === 0}
    <EmptyState
      title={m.billing_invoice_empty_title()}
      body={isOn(data.modules, 'deals')
        ? m.billing_invoice_empty_deals()
        : m.billing_invoice_empty_body()}
    >
      {#snippet icon()}<Receipt size={21} />{/snippet}
      {#snippet actions()}
        <a class="v2-btn v2-btn-primary" href={resolve('invoices/new')}>{m.billing_invoice_new()}</a
        >
        {#if isOn(data.modules, 'deals')}
          <a class="v2-btn" href={resolve('pipeline')}>{m.billing_invoice_open_pipeline()}</a>
        {/if}
      {/snippet}
    </EmptyState>
  {:else}
    <div class="v2-table-wrap">
      <table class="v2-table">
        <thead>
          <tr>
            <th>{m.billing_invoice_singular()}</th>
            <th>{m.common_account()}</th>
            <th>{m.common_status()}</th>
            <th class="v2-r">{m.items_amount()}</th>
            <th>{m.billing_invoice_due()}</th>
            <th class="v2-r">{m.billing_invoice_age()}</th>
            <th style="width:130px"></th>
          </tr>
        </thead>
        <tbody>
          {#each invoices as inv (inv.id)}
            {@const late = isLate(inv)}
            <tr>
              <td>
                <a class="v2-row-link" href={resolve(`invoices/${inv.id}`)}>
                  <span class="v2-table-primary v2-num" style="font-size:13px"
                    >{inv.invoice_number}</span
                  >
                </a>
              </td>
              <td>{inv.account.name}</td>
              <td>
                <Pill tone={INVOICE_STATUS_TONE[inv.status]}>{invoiceStatusLabel(inv.status)}</Pill>
              </td>
              <td class="v2-r v2-num" style="font-weight:600"
                >{money(inv.total_amount, inv.currency)}</td
              >
              <td>{shortDate(inv.due_date)}</td>
              <td
                class="v2-r v2-num"
                class:v2-muted={!late}
                style={late ? 'color:var(--v2-rust);font-weight:600' : ''}
              >
                {ageLabel(inv)}
              </td>
              <td>
                {#if inv.status === 'Overdue' || inv.status === 'Draft'}
                  <form
                    method="POST"
                    action="?/send"
                    use:enhance={() => {
                      sending[inv.id] = true;
                      return async ({ update }) => {
                        await update();
                        sending[inv.id] = false;
                      };
                    }}
                  >
                    <input type="hidden" name="id" value={inv.id} />
                    <button class="v2-btn v2-btn-sm" disabled={sending[inv.id]}>
                      {#if sending[inv.id]}{m.auth_sending()}{:else if inv.status === 'Overdue'}{m.billing_invoice_send_reminder()}{:else}{m.billing_invoice_send()}{/if}
                    </button>
                  </form>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="v2-sub v2-pad" style="font-size:12px;padding-bottom:24px">
      {#each messageParts(({ shown, total }) => m.billing_list_shown_count( { shown, total } ), 'shown', 'total') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else if part.slot === 'shown'}<span class="v2-num">{invoices.length}</span>
        {:else}<span class="v2-num">{count(totals.count)}</span>
        {/if}
      {/each}
    </p>
  {/if}
</div>
