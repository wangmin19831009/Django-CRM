<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { resolve } from '$app/paths';
  /**
   * Billing schedules. Each row answers one question: when does this next
   * generate an invoice, and does anyone have to do anything when it does.
   *
   * `auto_send` is the field that decides that, and v1 buried it inside an
   * edit form. A schedule with auto_send off generates a draft and stops, so
   * unless somebody remembers, the customer never gets billed. The failure is
   * silent and looks exactly like success. It is a column here.
   */
  import { page } from '$app/state';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SectionTabs from '#lib/v2/components/SectionTabs.svelte';
  import StatCard from '#lib/v2/components/StatCard.svelte';
  import FilterBar from '#lib/v2/components/FilterBar.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import { enhance } from '$app/forms';
  import { money, count, shortDate, daysSince } from '#lib/v2/format.js';
  import { RECURRING_FREQUENCY_LABEL, PAYMENT_TERMS_LABEL } from '#lib/v2/enums.js';
  import { Plus, RefreshCw, Hand, Pause, Play } from '@lucide/svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let totals = $derived(data.totals);

  const frequency = (s: { frequency: string; custom_days: number | null }) =>
    s.frequency === 'CUSTOM'
      ? m.billing_recurring_custom_frequency({ days: String(s.custom_days) })
      : RECURRING_FREQUENCY_LABEL[s.frequency];

  /** Next run, or why there isn't one. A paused schedule has no next run. */
  function nextRun(s: { is_active: boolean; next_generation_date: string | null }) {
    if (!s.is_active) return { text: m.billing_recurring_paused(), tone: 'muted' };
    const n = daysSince(s.next_generation_date);
    if (n === null) return { text: shortDate(s.next_generation_date), tone: 'normal' };
    if (n > 0) return { text: m.billing_recurring_overdue({ days: n }), tone: 'late' };
    if (n === 0) return { text: m.billing_recurring_today(), tone: 'soon' };
    if (Math.abs(n) <= 7)
      return { text: m.billing_recurring_next_in({ days: Math.abs(n) }), tone: 'soon' };
    return { text: shortDate(s.next_generation_date), tone: 'normal' };
  }

  /** An end date that has nearly arrived stops the schedule without warning. */
  const endingSoon = (s: { is_active: boolean; end_date: string | null }) => {
    if (!s.end_date || !s.is_active) return false;
    const n = daysSince(s.end_date);
    return n !== null && n <= 0 && Math.abs(n) <= 14;
  };
</script>

<PageHeader title={m.billing_recurring_heading()}>
  {#snippet sub()}
    {#each messageParts(({ count }) => m.billing_recurring_active_total( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(totals.active)}</span>
      {/if}
    {/each} ·
    {#each messageParts(({ amount }) => m.billing_recurring_monthly_total( { amount } ), 'amount') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{money(totals.monthly_run_rate, data.org.currency)}</span>
      {/if}
    {/each}
  {/snippet}
  {#snippet actions()}
    <a class="v2-btn v2-btn-primary" href={resolve('invoices/recurring/new')}
      ><Plus />{m.billing_recurring_new()}</a
    >
  {/snippet}
</PageHeader>

<SectionTabs set="invoices" />

{#if page.url.search}
  <p class="v2-sub" style="font-size:11.5px;margin:8px 0 0">
    {m.billing_list_filtered_summary()}
  </p>
{/if}

{#if form?.error}
  <div class="v2-pad" style="padding-top:12px;flex:none">
    <p class="rec-error" role="alert">{form.error}</p>
  </div>
{/if}

<div class="v2-pad" style="padding-top:16px;flex:none">
  <div class="v2-stats">
    <StatCard
      label={m.billing_recurring_monthly_run_rate()}
      value={money(totals.monthly_run_rate, data.org.currency)}
      tone="ink"
      detail={m.billing_recurring_monthly_run_rate_detail()}
    />
    <StatCard label={m.billing_recurring_active()} value={count(totals.active)} tone="moss" />
    <StatCard
      label={m.billing_recurring_generating_soon()}
      value={count(totals.due_within_7d)}
      tone="clay"
      detail={m.billing_recurring_generating_soon_detail()}
    />
    <StatCard label={m.billing_recurring_schedules()} value={count(totals.count)} tone="slate" />
  </div>
</div>

<FilterBar page="recurring" url={page.url} meta={m.billing_recurring_sort()} />

<div class="v2-scroll">
  {#if data.schedules.length === 0}
    <EmptyState title={m.billing_recurring_empty_title()} body={m.billing_recurring_empty_body()}>
      {#snippet icon()}<RefreshCw size={21} />{/snippet}
      {#snippet actions()}
        <a class="v2-btn v2-btn-primary" href={resolve('invoices/recurring/new')}
          >{m.billing_recurring_new()}</a
        >
      {/snippet}
    </EmptyState>
  {:else}
    <div class="v2-table-wrap">
      <table class="v2-table">
        <thead>
          <tr>
            <th>{m.billing_recurring_schedule()}</th>
            <th>{m.common_account()}</th>
            <th>{m.billing_recurring_every()}</th>
            <th>{m.billing_recurring_generation()}</th>
            <th class="v2-r">{m.items_amount()}</th>
            <th class="v2-r">{m.billing_recurring_next()}</th>
          </tr>
        </thead>
        <tbody>
          {#each data.schedules as s (s.id)}
            {@const next = nextRun(s)}
            <tr style={s.is_active ? '' : 'opacity:.6'}>
              <td>
                <span class="v2-table-primary">{s.title}</span>
                <span class="v2-table-secondary" style="display:block">
                  {PAYMENT_TERMS_LABEL[s.payment_terms]} ·
                  {#each messageParts(({ count }) => m.billing_recurring_raised_count( { count } ), 'count') as part, position (position)}
                    {#if typeof part === 'string'}{part}
                    {:else}<span class="v2-num">{s.invoices_generated}</span>
                    {/if}
                  {/each}
                </span>
              </td>
              <td>
                <a href={resolve(`accounts/${s.account.id}`)} style="color:inherit"
                  >{s.account.name}</a
                >
                <span class="v2-table-secondary" style="display:block">{s.contact}</span>
              </td>
              <td>{frequency(s)}</td>
              <td>
                <!-- Sends itself, or waits for a person. Two different jobs,
                     and the row says which one this is. -->
                {#if s.auto_send}
                  <Pill tone="moss" dot>{m.billing_recurring_auto_send()}</Pill>
                {:else}
                  <span style="display:inline-flex;gap:6px;align-items:center">
                    <Hand size={13} style="color:var(--v2-clay)" />
                    <span style="font-size:12.5px">{m.billing_recurring_drafts()}</span>
                  </span>
                {/if}
                {#if endingSoon(s)}
                  <span class="v2-table-secondary" style="display:block;color:var(--v2-clay)">
                    {m.billing_recurring_end_date({ date: shortDate(s.end_date) })}
                  </span>
                {/if}
              </td>
              <td class="v2-r v2-num" style="font-weight:600"
                >{money(s.total_amount, s.currency)}</td
              >
              <td class="v2-r">
                <div class="rec-next">
                  <span
                    style={next.tone === 'late'
                      ? 'color:var(--v2-rust);font-weight:600'
                      : next.tone === 'soon'
                        ? 'color:var(--v2-clay);font-weight:600'
                        : next.tone === 'muted'
                          ? 'color:var(--v2-slate)'
                          : ''}
                  >
                    {next.text}
                  </span>
                  <!-- Pause a live schedule or resume a paused one. The one
                       write a schedule worklist needs, next to the state it
                       changes. The API refuses schedules that aren't yours. -->
                  <form method="POST" action="?/toggle" use:enhance>
                    <input type="hidden" name="id" value={s.id} />
                    <button class="v2-btn v2-btn-sm rec-toggle" type="submit">
                      {#if s.is_active}<Pause size={12} />{m.billing_recurring_pause()}{:else}<Play
                          size={12}
                        />{m.billing_recurring_resume()}{/if}
                    </button>
                  </form>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="v2-sub v2-pad" style="font-size:12px;padding-bottom:24px">
      {#each messageParts(({ shown, total }) => m.billing_list_shown_count( { shown, total } ), 'shown', 'total') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else if part.slot === 'shown'}<span class="v2-num">{data.schedules.length}</span>
        {:else}<span class="v2-num">{count(totals.count)}</span>
        {/if}
      {/each}
    </p>
  {/if}
</div>

<style>
  .rec-error {
    margin: 0;
    padding: 8px 12px;
    border: 1px solid color-mix(in srgb, var(--v2-rust) 40%, transparent);
    border-radius: 6px;
    background: color-mix(in srgb, var(--v2-rust) 8%, transparent);
    color: var(--v2-rust);
    font-size: 13px;
  }
  /* Next-run text with its pause/resume control stacked beneath, right-aligned. */
  .rec-next {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 5px;
  }
  .rec-toggle {
    gap: 4px;
  }
</style>
