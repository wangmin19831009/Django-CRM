<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { localizedLabels } from '#lib/v2/labels.js';
  import { resolve } from '$app/paths';
  /**
   * Where the money is.
   *
   * The one decision that shapes this page: **"not yet due" is not aging.**
   * The API returns it in the same aging response, and v1 draws it as the
   * first bucket, where it is by far the biggest bar, so the chart reads as
   * mostly healthy while $80,150 is genuinely late. Here the not-yet-due
   * figure is stated once, as context, and the aging chart contains only money
   * that is actually overdue.
   *
   * No chart library. Two bar shapes and a table do everything this page
   * needs, and shipping a charting dependency to draw sixteen rectangles costs
   * more than it explains.
   *
   * Every figure is server-computed over the whole window, nothing here is
   * summed from a page of invoices.
   *
   * Money is shown one currency at a time. There are no exchange rates, so the
   * server never adds two currencies together and neither does this page: an
   * org with invoices in several currencies gets a switcher, and every figure,
   * bar and row below it is in the chosen one.
   */
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SectionTabs from '#lib/v2/components/SectionTabs.svelte';
  import StatCard from '#lib/v2/components/StatCard.svelte';
  import CurrencySwitch from '#lib/v2/components/CurrencySwitch.svelte';
  import { money, count } from '#lib/v2/format.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  let canView = $derived(data.can_view);

  let picked: string | null = $state(null);
  /** The picked currency, else the org's own, else the first one invoiced in. */
  let cur = $derived(
    picked !== null && data.currencies.includes(picked)
      ? picked
      : data.currencies.includes(data.org.currency)
        ? data.org.currency
        : (data.currencies[0] ?? data.org.currency)
  );
  let v = $derived(data.byCurrency[cur] ?? data.blank);
  let d = $derived(v.dashboard);
  let aging = $derived(v.aging);

  let peak = $derived(
    Math.max(...v.revenue.flatMap((r: { invoiced: number; paid: number }) => [r.invoiced, r.paid]))
  );
  let agingPeak = $derived(Math.max(...aging.buckets.map((b: { amount: number }) => b.amount)));

  /** "2026-07" → "Jul". The year only appears where it changes. */
  const MONTH = [
    m.billing_report_month_jan,
    m.billing_report_month_feb,
    m.billing_report_month_mar,
    m.billing_report_month_apr,
    m.billing_report_month_may,
    m.billing_report_month_jun,
    m.billing_report_month_jul,
    m.billing_report_month_aug,
    m.billing_report_month_sep,
    m.billing_report_month_oct,
    m.billing_report_month_nov,
    m.billing_report_month_dec
  ];
  // `period` is null only for a row the API could not date, which has no month.
  const monthLabel = (period: string | null) =>
    period ? MONTH[Number(period.slice(5, 7)) - 1]?.() : '';

  const agingLabels = localizedLabels({
    '1_30': m.billing_report_aging_1_30,
    '31_60': m.billing_report_aging_31_60,
    '61_90': m.billing_report_aging_61_90,
    '90_plus': m.billing_report_aging_90_plus
  });

  let collected = $derived(
    d.total_invoiced ? Math.round((d.total_paid / d.total_invoiced) * 100) : 0
  );
</script>

<PageHeader title={m.nav_invoices()}>
  {#snippet sub()}
    {#if canView}
      {#each messageParts(({ count }) => m.billing_report_window( { count } ), 'count') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else}<span class="v2-num">{data.window_months}</span>
        {/if}
      {/each} ·
      {#each messageParts(({ count }) => m.billing_invoice_total_count( { count } ), 'count') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else}<span class="v2-num">{count(data.invoice_count)}</span>
        {/if}
      {/each}
    {:else}
      {m.billing_report_heading()}
    {/if}
  {/snippet}
</PageHeader>

<SectionTabs set="invoices" />

{#if !canView}
  <div class="v2-pad" style="padding-top:40px">
    <div class="v2-card rep-locked">
      <strong>{m.billing_report_admin_only()}</strong>
      <p>
        {#each messageParts(({ invoices, estimates }) => m.billing_report_restricted( { invoices, estimates } ), 'invoices', 'estimates') as part, position (position)}
          {#if typeof part === 'string'}{part}
          {:else if part.slot === 'invoices'}<a href={resolve('invoices')}>{m.nav_invoices()}</a>
          {:else}<a href={resolve('invoices/estimates')}>{m.enum_target_model_estimate()}</a>
          {/if}
        {/each}
      </p>
    </div>
  </div>
{:else}
  <div class="v2-pad" style="padding-top:16px;flex:none">
    <CurrencySwitch currencies={data.currencies} current={cur} onpick={(c) => (picked = c)} />
    <div class="v2-stats">
      <StatCard
        label={m.billing_report_invoiced()}
        value={money(d.total_invoiced, cur)}
        tone="ink"
      />
      <StatCard
        label={m.billing_report_collected()}
        value={money(d.total_paid, cur)}
        tone="moss"
        detail={m.billing_report_collected_share({ percent: collected })}
      />
      <StatCard
        label={m.enum_invoice_status_overdue()}
        value={money(d.overdue_amount, cur)}
        tone={d.overdue_amount > 0 ? 'rust' : 'slate'}
        detail={m.billing_report_past_due_count({ count: count(aging.overdue_count) })}
      />
      <StatCard
        label={m.billing_report_average_time_to_pay()}
        value={m.billing_report_days_short({ days: data.average_days_to_pay })}
        tone="slate"
        detail={m.billing_report_issue_to_payment()}
      />
    </div>
  </div>

  <div class="v2-scroll">
    <div class="v2-pad" style="padding-bottom:32px">
      <div class="v2-split-wide">
        <div>
          <div class="v2-label" style="margin-bottom:12px">{m.billing_report_monthly_title()}</div>
          <div class="v2-card" style="padding:16px 18px 14px">
            <!-- Side by side, never stacked: a stacked column's height would
               read as invoiced + paid, which is not a quantity anyone has. -->
            <div class="v2-cols">
              {#each v.revenue as r (r.period)}
                <div
                  class="v2-col"
                  title={m.billing_report_monthly_column_title({
                    month: monthLabel(r.period),
                    invoiced: money(r.invoiced, cur),
                    collected: money(r.paid, cur)
                  })}
                >
                  <i class="in" style="height:{(r.invoiced / peak) * 100}%"></i>
                  <i class="out" style="height:{(r.paid / peak) * 100}%"></i>
                </div>
              {/each}
            </div>
            <div class="v2-cols-axis">
              {#each v.revenue as r (r.period)}
                <span>{monthLabel(r.period)}</span>
              {/each}
            </div>

            <div class="v2-sub" style="font-size:11.5px;margin-top:12px">
              <i class="v2-swatch v2-swatch-in"></i>{m.billing_report_invoiced_legend()}
              <i class="v2-swatch" style="margin-left:10px"
              ></i>{m.billing_report_collected_legend()}
            </div>

            <!-- Said once, here, rather than left to be misread every month. -->
            <p class="v2-sub" style="font-size:11.5px;margin:11px 0 0;line-height:1.5">
              {m.billing_report_monthly_hint()}
            </p>
          </div>
        </div>

        <div>
          <div class="v2-label" style="margin-bottom:12px">{m.billing_report_aging_title()}</div>
          <div class="v2-card" style="padding:16px 18px">
            <div style="display:flex;flex-direction:column;gap:13px">
              {#each aging.buckets as b (b.key)}
                <div>
                  <div style="display:flex;align-items:baseline;gap:8px;margin-bottom:5px">
                    <span style="font-size:12.5px">{agingLabels[b.key] ?? b.label}</span>
                    <span class="v2-sub" style="font-size:11px">
                      {#each messageParts(({ count }) => m.billing_invoice_total_count( { count } ), 'count') as part, position (position)}
                        {#if typeof part === 'string'}{part}
                        {:else}<span class="v2-num">{count(b.count)}</span>
                        {/if}
                      {/each}
                    </span>
                    <span class="v2-num" style="margin-left:auto;font-size:13px;font-weight:600">
                      {money(b.amount, cur)}
                    </span>
                  </div>
                  <div class="v2-bar">
                    <i
                      style="width:{(b.amount / agingPeak) * 100}%;{b.key === '90_plus'
                        ? 'background:var(--v2-rust)'
                        : ''}"
                    ></i>
                  </div>
                </div>
              {/each}
            </div>

            <!--
            Not-yet-due money stated as context, deliberately outside the
            chart. In the API response it is just another bucket, and drawn as
            one it dwarfs the rest and makes late money look small.
          -->
            <div class="v2-aging-note">
              <span class="v2-sub">{m.billing_report_not_yet_due()}</span>
              <span class="v2-num" style="font-size:13px"
                >{money(aging.not_yet_due.amount, cur)}</span
              >
              <span class="v2-sub" style="font-size:11px">
                {m.billing_report_not_yet_due_count({ count: count(aging.not_yet_due.count) })}
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Full width, below the split. The chart and the aging bars are close
         enough in height to sit side by side; adding the table to either
         column left the other one blank for a third of the page. -->
      <div>
        <div class="v2-label" style="margin:22px 0 10px">{m.billing_report_overdue_accounts()}</div>
        <div class="v2-table-wrap">
          <table class="v2-table">
            <thead>
              <tr>
                <th>{m.common_account()}</th>
                <th style="text-align:right">{m.nav_invoices()}</th>
                <th style="text-align:right">{m.billing_report_oldest()}</th>
                <th style="text-align:right">{m.enum_invoice_status_overdue()}</th>
              </tr>
            </thead>
            <tbody>
              {#each v.overdueByAccount as a (a.id)}
                <tr>
                  <td class="v2-table-primary">
                    <a
                      href={resolve(`accounts/${a.id}`)}
                      style="color:inherit;text-decoration:none"
                    >
                      {a.name}
                    </a>
                  </td>
                  <td class="v2-num" style="text-align:right">{a.count}</td>
                  <td
                    class="v2-num"
                    style="text-align:right;{a.oldest_days > 90 ? 'color:var(--v2-rust)' : ''}"
                  >
                    {m.billing_report_days_short({ days: a.oldest_days })}
                  </td>
                  <td class="v2-num" style="text-align:right;font-weight:600"
                    >{money(a.amount, cur)}</td
                  >
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <p class="v2-sub" style="font-size:11.5px;margin-top:10px">
          {m.billing_report_full_balance({ count: v.overdueByAccount.length })}
        </p>
      </div>
    </div>
  </div>
{/if}

<style>
  .rep-locked {
    max-width: 560px;
    /* Centre it: this card is the whole page for a non-admin, so left-hugging
       it strands the rest of a wide screen. Matches the tickets/analytics gate. */
    margin-inline: auto;
    padding: 20px 22px;
  }
  .rep-locked p {
    margin: 8px 0 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--v2-slate);
  }
  .rep-locked a {
    color: var(--v2-ink);
  }
  .v2-aging-note {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 16px;
    padding-top: 13px;
    border-top: 1px solid var(--v2-line-soft);
    font-size: 12.5px;
  }
</style>
