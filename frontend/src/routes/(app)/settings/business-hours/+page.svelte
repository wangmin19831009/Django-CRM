<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { localizedLabels } from '#lib/v2/labels.js';
  import { resolve } from '$app/paths';
  /**
   * The calendar every response target is measured against.
   *
   * This page is small but it is the reason "answered in 4h" means anything.
   * A ticket opened at 17:20 on Friday and answered at 09:10 on Monday is
   * either fifteen hours late or fifty minutes early, and only this calendar
   * decides which. v1 hid it three levels into a settings dropdown, so the
   * analytics page reported numbers nobody could interpret.
   *
   * Closed days and holidays are shown, not omitted. A blank row for Saturday
   * reads as missing data; "Closed" reads as a decision.
   *
   * "Edit hours" and "Add" open the two panels below. `data.can_edit` only
   * decides whether those controls are offered: it is a display hint decoded
   * from the JWT, never the authorization decision. The backend re-derives
   * admin status from `request.profile` on every write and is what actually
   * refuses a non-admin.
   */
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SettingsCrumb from '#lib/v2/components/SettingsCrumb.svelte';
  import SettingsFormPanel from '#lib/v2/components/SettingsFormPanel.svelte';
  import ConfirmAction from '#lib/v2/components/ConfirmAction.svelte';
  import { shortDate, relativeDays } from '#lib/v2/format.js';
  import { weeklyHours, isAlwaysOn } from './week.js';
  import { Plus, Clock, TriangleAlert } from '@lucide/svelte';
  import type { PageProps } from './$types';

  const weekdayLabels = localizedLabels({
    Monday: m.settings_business_hours_monday,
    Tuesday: m.settings_business_hours_tuesday,
    Wednesday: m.settings_business_hours_wednesday,
    Thursday: m.settings_business_hours_thursday,
    Friday: m.settings_business_hours_friday,
    Saturday: m.settings_business_hours_saturday,
    Sunday: m.settings_business_hours_sunday
  });

  let { data, form }: PageProps = $props();

  let calendar = $derived(data.calendar);

  let weekly = $derived(weeklyHours(calendar.days));

  /** See `week.js`: this is the state where the engine drops the calendar and
   *  runs the clock, so the page has to contradict its own rows. */
  let alwaysOn = $derived(isAlwaysOn(calendar.days));
  const todayName = new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date());

  // `null` when the panel is closed. One panel for the week, so only one
  // edit can be in flight at a time.
  let editingHours = $state(false);

  // The week being edited, seeded from `calendar.days` when the panel opens.
  // A day's key is its own name lower-cased ("Monday" → "monday"), the same
  // prefix the model's fourteen flat fields use, so no separate label map is
  // needed here. `closed` drives both the checkbox and whether the two time
  // inputs are disabled; a closed day still carries a sensible default time
  // so re-opening it doesn't hand back a blank field.
  let hourRows = $state<
    { day: string; key: string; open: string; close: string; closed: boolean }[]
  >([]);

  function openHoursEdit() {
    hourRows = calendar.days.map((d) => ({
      day: d.day,
      key: d.day.toLowerCase(),
      open: d.open ?? '09:00',
      close: d.close ?? '17:00',
      closed: !d.open
    }));
    editingHours = true;
  }

  // `null` when the panel is closed.
  let addingHoliday = $state(false);
  const timeZoneExample = 'America/New_York';
</script>

<PageHeader title={m.settings_business_hours_title()}>
  {#snippet crumb()}<SettingsCrumb />{/snippet}
  {#snippet sub()}
    {calendar.name} · {calendar.timezone} ·
    {#if alwaysOn}
      {m.settings_business_hours_around_the_clock()}
    {:else}
      {#each messageParts(({ hours }) => m.settings_business_hours_weekly_total( { hours } ), 'hours') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else}<span class="v2-num">{weekly}</span>
        {/if}
      {/each}
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if data.can_edit && !editingHours}
      <button class="v2-btn v2-btn-primary" onclick={openHoursEdit}
        >{m.settings_business_hours_edit_hours()}</button
      >
    {/if}
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-top:18px;padding-bottom:32px">
    <div class="v2-split">
      <div>
        <div class="v2-label" style="margin-bottom:10px">
          {m.settings_business_hours_open_hours()}
        </div>

        {#if editingHours}
          <SettingsFormPanel
            title={m.settings_business_hours_edit_business_hours()}
            action="?/updateHours"
            error={form?.updateHours?.error}
            submitLabel={m.settings_business_hours_save_hours()}
            oncancel={() => (editingHours = false)}
            ondone={() => (editingHours = false)}
          >
            {#snippet fields()}
              <div class="v2-field">
                <label for="bh-name">{m.common_name()}</label>
                <input
                  id="bh-name"
                  class="v2-input"
                  name="name"
                  maxlength="100"
                  required
                  value={calendar.name}
                />
              </div>

              <div class="v2-field">
                <label for="bh-timezone">{m.settings_business_hours_timezone()}</label>
                <input
                  id="bh-timezone"
                  class="v2-input"
                  name="timezone"
                  maxlength="64"
                  required
                  value={calendar.timezone}
                  placeholder={timeZoneExample}
                />
                <p class="v2-hint">{m.settings_business_hours_iana_timezone_name()}</p>
              </div>

              <div class="v2-field v2-sfp-wide">
                <label for="bh-day-0-open">{m.settings_business_hours_week()}</label>
                {#each hourRows as row, i (row.key)}
                  <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px">
                    <span style="width:84px;font-size:13px;flex:none"
                      >{weekdayLabels[row.day] ?? row.day}</span
                    >
                    <label
                      style="display:flex;gap:6px;align-items:center;font-size:12px;font-weight:400;flex:none"
                    >
                      <input
                        type="checkbox"
                        name="{row.key}_closed"
                        value="true"
                        bind:checked={row.closed}
                      />
                      {m.settings_business_hours_closed()}
                    </label>
                    <input
                      id={i === 0 ? 'bh-day-0-open' : undefined}
                      class="v2-input"
                      type="time"
                      name="{row.key}_open"
                      bind:value={row.open}
                      disabled={row.closed}
                      style="width:auto"
                    />
                    <span class="v2-sub">{m.settings_business_hours_to()}</span>
                    <input
                      class="v2-input"
                      type="time"
                      name="{row.key}_close"
                      bind:value={row.close}
                      disabled={row.closed}
                      style="width:auto"
                    />
                  </div>
                {/each}
              </div>
            {/snippet}
          </SettingsFormPanel>
        {/if}

        {#if alwaysOn}
          <div class="v2-bh-banner">
            <TriangleAlert size={17} style="color:var(--v2-clay);flex:none;margin-top:1px" />
            <div>
              <div style="font-weight:600;font-size:13px">
                {m.settings_business_hours_always_on_warning()}
              </div>
              <p class="v2-sub" style="font-size:12px;margin:4px 0 0">
                {m.settings_business_hours_always_on_warning_hint()}
              </p>
            </div>
          </div>
        {/if}

        <div class="v2-card" style="overflow:hidden">
          {#each calendar.days as d (d.day)}
            <div class="v2-setting" style={d.day === todayName ? 'background:var(--v2-hover)' : ''}>
              <div class="v2-setting-body">
                <b>{weekdayLabels[d.day] ?? d.day}</b>
                {#if d.day === todayName}
                  <span class="v2-sub" style="font-size:11px"
                    >{m.settings_business_hours_today()}</span
                  >
                {/if}
              </div>
              {#if d.open && d.close}
                <span class="v2-num" style="font-size:13px">{d.open} - {d.close}</span>
              {:else}
                <!-- Named, not blank. A blank cell reads as missing data. -->
                <span class="v2-sub" style="font-size:12.5px"
                  >{m.settings_business_hours_closed()}</span
                >
              {/if}
            </div>
          {/each}
        </div>

        {#if calendar.is_default}
          <p class="v2-sub" style="font-size:11.5px;margin-top:11px">
            {m.settings_business_hours_default_calendar_hint()}
          </p>
        {/if}
      </div>

      <div>
        <div style="display:flex;align-items:baseline;margin-bottom:10px">
          <div class="v2-label">{m.settings_business_hours_holidays()}</div>
          {#if data.can_edit && !addingHoliday}
            <button
              class="v2-btn v2-btn-sm"
              style="margin-left:auto"
              onclick={() => (addingHoliday = true)}
            >
              <Plus size={12} />{m.common_add()}
            </button>
          {/if}
        </div>

        {#if addingHoliday}
          <SettingsFormPanel
            title={m.settings_business_hours_add_holiday()}
            action="?/addHoliday"
            error={form?.addHoliday?.error}
            submitLabel={m.settings_business_hours_add_holiday()}
            oncancel={() => (addingHoliday = false)}
            ondone={() => (addingHoliday = false)}
          >
            {#snippet fields()}
              <div class="v2-field">
                <label for="bh-holiday-date">{m.settings_business_hours_date()}</label>
                <input id="bh-holiday-date" class="v2-input" type="date" name="date" required />
              </div>
              <div class="v2-field">
                <label for="bh-holiday-name">{m.common_name()}</label>
                <input
                  id="bh-holiday-name"
                  class="v2-input"
                  name="name"
                  maxlength="100"
                  required
                  placeholder={m.settings_business_hours_christmas()}
                />
              </div>
            {/snippet}
          </SettingsFormPanel>
        {/if}

        {#if form?.removeHoliday?.error}
          <p class="v2-error" style="margin-bottom:12px">{form.removeHoliday.error}</p>
        {/if}
        {#if form?.holidayAlreadyNamed}
          <!-- The POST is idempotent on date and answers 200 with the row that
               was already stored, so the name just typed was discarded. Silence
               here reads as a successful rename. -->
          <p class="v2-sub" style="margin-bottom:12px;font-size:12px">
            {#each messageParts(({ name }) => m.settings_business_hours_existing_holiday_notice( { name } ), 'name') as part, position (position)}
              {#if typeof part === 'string'}{part}
              {:else}<b style="font-weight:600">{form.holidayAlreadyNamed}</b>
              {/if}
            {/each}
          </p>
        {/if}

        <div class="v2-card" style="overflow:hidden">
          {#each calendar.holidays as h (h.id)}
            <div class="v2-setting">
              <div class="v2-setting-body">
                <b>{h.name}</b>
                <span class="v2-sub" style="font-size:11.5px">{relativeDays(h.date)}</span>
              </div>
              <span class="v2-num" style="font-size:12.5px">{shortDate(h.date)}</span>
              {#if data.can_edit}
                <ConfirmAction
                  action="?/removeHoliday"
                  label={m.settings_business_hours_remove()}
                  confirmLabel={m.settings_business_hours_remove()}
                  explain={m.settings_business_hours_remove_holiday_confirm()}
                  hidden={{ holiday_id: h.id }}
                />
              {/if}
            </div>
          {:else}
            <p class="v2-sub" style="padding:14px 16px;font-size:12.5px;margin:0">
              {m.settings_business_hours_holidays_empty()}
            </p>
          {/each}
        </div>

        <div
          style="display:flex;gap:10px;align-items:flex-start;margin-top:18px;padding:14px 16px;border:1px solid var(--v2-line);border-radius:var(--v2-radius)"
        >
          <Clock size={16} style="color:var(--v2-slate);flex:none;margin-top:1px" />
          <div>
            <div style="font-weight:600;font-size:13px">
              {m.settings_business_hours_what_this_changes()}
            </div>
            <p class="v2-sub" style="font-size:12px;margin:4px 0 0">
              {#if alwaysOn}
                <!-- The claim above this branch is false when nothing is open:
                     `_has_any_open_window` is what decides whether the calendar
                     is consulted at all, and with no open day it is not. -->
                {m.settings_business_hours_always_on_explanation()}
              {:else}
                {#if calendar.days[0].open}
                  {#each messageParts(({ time }) => m.settings_business_hours_target_monday( { time } ), 'time') as part, position (position)}
                    {#if typeof part === 'string'}{part}
                    {:else}<span class="v2-num">{calendar.days[0].open}</span>
                    {/if}
                  {/each}{:else}
                  {m.settings_business_hours_target_next_open()}
                {/if}
              {/if}
            </p>
            <p class="v2-sub" style="font-size:12px;margin:8px 0 0">
              {#each messageParts(({ link }) => m.settings_business_hours_analytics_calendar( { link } ), 'link') as part, position (position)}
                {#if typeof part === 'string'}{part}
                {:else}<a href={resolve('tickets/analytics')} style="color:inherit"
                    >{m.settings_business_hours_service_analytics()}</a
                  >
                {/if}
              {/each}
            </p>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>

<style>
  .v2-bh-banner {
    display: flex;
    gap: 11px;
    align-items: flex-start;
    padding: 14px 16px;
    margin-bottom: 12px;
    border: 1px solid var(--v2-line);
    border-radius: var(--v2-radius);
    background: var(--v2-card);
  }
</style>
