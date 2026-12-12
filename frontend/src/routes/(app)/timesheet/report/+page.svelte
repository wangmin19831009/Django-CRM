<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  /**
   * Where the time went: totals by agent, ticket, project or account over a
   * window, with each agent's billable share.
   *
   * The timesheet answers "what did I do this week". This answers the two
   * questions asked of that data afterwards, which are somebody else's: how
   * much of the month went to this account, and what of it can be billed.
   *
   * The filter bar is a plain GET form, so the report is a URL. That is what
   * makes it shareable, reloadable, and what lets the CSV link be the same
   * query string pointed at the export proxy. No JavaScript is needed for any
   * of it.
   */
  import { resolve } from '$app/paths';
  import { asInternalPath } from '#lib/utils/paths.js';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import StatCard from '#lib/v2/components/StatCard.svelte';
  import { money, count, shortDate, hoursMinutes as hm } from '#lib/v2/format.js';
  import { billableSharePercent } from '#lib/v2/time-entry.js';
  import { Download } from '@lucide/svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  let report = $derived(data.report);
  let filters = $derived(data.filters);

  const GROUPS = [
    { value: 'agent', label: m.work_timesheet_agent() },
    { value: 'ticket', label: m.work_timesheet_ticket() },
    { value: 'project', label: m.work_timesheet_project() },
    { value: 'account', label: m.common_account() }
  ];
  let groups = $derived(GROUPS.filter((g) => g.value !== 'project' || data.projectsOn));

  /** What each row's name means, said once above the table rather than per row. */
  const GROUP_NOUN = {
    agent: m.work_timesheet_agent(),
    ticket: m.work_timesheet_ticket(),
    project: m.work_timesheet_project(),
    account: m.common_account()
  } as Record<string, string>;

  /** Where a row's name links, or null for a bucket with no record (`key` null). */
  const ROW_HREF = {
    ticket: 'tickets',
    project: 'projects',
    account: 'accounts'
  } as Record<string, string>;
  let byAgent = $derived(report.group_by === 'agent');

  let billableShare = $derived(
    report.totals.total_minutes
      ? Math.round((report.totals.billable_minutes / report.totals.total_minutes) * 100)
      : 0
  );

  /**
   * The window and filters as a query string, for the CSV link.
   *
   * Built from what the API reported on, not from the form's current state:
   * the link has to export the table being looked at, and an unsubmitted
   * change to a date input has not reached the table yet.
   */
  let exportQuery = $derived.by(() => {
    const qs = new URLSearchParams({
      start: report.start,
      end: report.end,
      group_by: report.group_by
    });
    if (filters.billable === 'true' || filters.billable === 'false') {
      qs.set('billable', filters.billable);
    }
    if (filters.project) qs.set('project', filters.project);
    return qs.toString();
  });

  /** Currency for the value column. One symbol cannot label a mixed sum. */
  let currency = $derived(
    report.currencies?.length === 1 ? report.currencies[0] : data.org.currency
  );
</script>

<PageHeader title={m.work_timesheet_time_report()}>
  {#snippet crumb()}
    <a href={resolve('timesheet')}>{m.nav_timesheet()}</a>
  {/snippet}
  {#snippet sub()}
    {filters.project
      ? m.work_timesheet_report_one_project_summary({
          start: shortDate(report.start),
          end: shortDate(report.end),
          group: (GROUP_NOUN[report.group_by] ?? report.group_by).toLowerCase()
        })
      : m.work_timesheet_report_summary({
          start: shortDate(report.start),
          end: shortDate(report.end),
          group: (GROUP_NOUN[report.group_by] ?? report.group_by).toLowerCase()
        })}
  {/snippet}
  {#snippet actions()}
    <!-- An anchor, not a fetch: the browser's own download, and the proxy
         behind it adds the token the httpOnly cookie will not hand over. -->
    <a
      class="v2-btn export"
      href="/api/time-entries/report/export/?{exportQuery}"
      data-sveltekit-reload
    >
      <Download size={12} />{m.work_timesheet_export_csv()}
    </a>
  {/snippet}
</PageHeader>

<div class="v2-pad" style="padding-top:16px;flex:none">
  <form method="GET" class="filters">
    {#if filters.project}
      <input type="hidden" name="project" value={filters.project} />
    {/if}
    <div class="v2-field">
      <label for="r-start">{m.work_timesheet_from()}</label>
      <input id="r-start" class="v2-input" type="date" name="start" value={report.start} />
    </div>
    <div class="v2-field">
      <label for="r-end">{m.work_timesheet_to()}</label>
      <input id="r-end" class="v2-input" type="date" name="end" value={report.end} />
    </div>
    <div class="v2-field">
      <label for="r-group">{m.work_timesheet_group_by()}</label>
      <select id="r-group" class="v2-input" name="group_by" value={report.group_by}>
        {#each groups as group (group.value)}
          <option value={group.value}>{group.label}</option>
        {/each}
      </select>
    </div>
    <div class="v2-field">
      <label for="r-billable">{m.common_show()}</label>
      <select id="r-billable" class="v2-input" name="billable" value={filters.billable ?? ''}>
        <option value="">{m.work_timesheet_all_time()}</option>
        <option value="true">{m.work_timesheet_billable_only()}</option>
        <option value="false">{m.work_timesheet_non_billable_only()}</option>
      </select>
    </div>
    <button class="v2-btn v2-btn-primary filters-go">{m.common_apply()}</button>
  </form>
  {#if filters.project}
    <p class="v2-sub" style="font-size:12px;margin:8px 0 0">
      {m.work_timesheet_report_one_project()}
      <a href={resolve(`projects/${filters.project}`)}>{m.work_timesheet_open_the_project()}</a> ·
      <a href={resolve('timesheet/report')}>{m.work_timesheet_show_all_time()}</a>
    </p>
  {/if}

  <div class="v2-stats" style="margin-top:14px">
    <StatCard
      label={m.work_timesheet_logged()}
      value={hm(report.totals.total_minutes)}
      tone="ink"
    />
    <StatCard
      label={m.work_timesheet_billable()}
      value={hm(report.totals.billable_minutes)}
      tone="moss"
      detail={m.work_timesheet_billable_percent({ percent: billableShare })}
    />
    <StatCard
      label={m.work_timesheet_billable_value()}
      value={money(report.totals.billable_value, currency)}
      tone="slate"
      detail={report.currencies?.length > 1
        ? m.work_timesheet_mixed_currencies({ currencies: report.currencies.join(', ') })
        : m.work_timesheet_rate_hint()}
    />
    <StatCard
      label={m.work_timesheet_entries()}
      value={count(report.totals.entry_count)}
      tone="slate"
    />
  </div>
</div>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-bottom:32px">
    {#if report.rows.length === 0}
      <p class="v2-sub" style="font-size:12.5px">
        {m.work_timesheet_report_empty()}
      </p>
    {:else}
      <div class="v2-table-wrap">
        <table class="v2-table">
          <thead>
            <tr>
              <th>{GROUP_NOUN[report.group_by] ?? ''}</th>
              <th class="v2-r">{m.work_timesheet_entries()}</th>
              <th class="v2-r">{m.work_timesheet_billable()}</th>
              {#if byAgent}<th class="v2-r">{m.work_timesheet_billable_share()}</th>{/if}
              <th class="v2-r">{m.common_value()}</th>
              <th class="v2-r">{m.work_timesheet_logged()}</th>
            </tr>
          </thead>
          <tbody>
            {#each report.rows as row (row.key ?? row.name)}
              <tr>
                <td data-m="title">
                  {#if ROW_HREF[report.group_by] && row.key}
                    <a
                      href={resolve(asInternalPath(`/${ROW_HREF[report.group_by]}/${row.key}`))}
                      class="v2-table-primary">{row.name}</a
                    >
                  {:else}
                    {row.name}
                  {/if}
                </td>
                <td class="v2-num v2-r" data-m="meta" data-l="entries">{count(row.entry_count)}</td>
                <td class="v2-num v2-r" data-m="meta" data-l="billable">
                  {hm(row.billable_minutes)}
                </td>
                {#if byAgent}
                  {@const share = billableSharePercent(row)}
                  <td class="v2-num v2-r" data-m="meta" data-l="share">
                    {share === null ? m.work_timesheet_no_time() : `${share}%`}
                  </td>
                {/if}
                <td class="v2-num v2-r" data-m="meta" data-l="worth">
                  {money(row.billable_value, currency)}
                </td>
                <td class="v2-num v2-r" data-m="tag">{hm(row.total_minutes)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </div>
</div>

<style>
  .filters {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    flex-wrap: wrap;
  }
  .filters .v2-field {
    margin-bottom: 0;
    flex: 1 1 150px;
  }
  .filters-go {
    height: 36px;
  }

  @media (max-width: 768px) {
    /* Two fields a row on a phone: four full-width inputs stacked would put
       Apply below the fold on every load. The dates pair, the pickers pair. */
    .filters .v2-field {
      flex: 1 1 calc(50% - 5px);
    }
    .filters-go {
      flex: 1 0 100%;
      min-height: 44px;
    }
    /* Thumb-sized. The shared control is 40px, which is fine under a mouse
       and short of the 44px this app holds phone targets to. */
    .filters :global(.v2-input),
    .export {
      min-height: 44px;
    }
  }
</style>
