<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  /**
   * Your own account.
   *
   * The fields that are NOT editable here are the interesting ones. Role is
   * shown and cannot be changed from this page. The API refuses to let anyone
   * change their own role (ProfileSelfUpdateSerializer names only name and
   * phone), and an input that always fails is worse than no input. Same for the
   * organisation: which org you are in decides which rows you can see at all,
   * and it comes from the JWT, not from a form.
   *
   * Two things you CAN do: edit your name and phone (PATCH /profile/), and
   * switch org, a real action that re-issues the token rather than editing a
   * field, so it goes through its own action and the copy says so.
   */
  import { enhance, type SubmitFunction } from '$app/forms';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import Avatar from '#lib/v2/components/Avatar.svelte';
  import { relativeDays, shortDate, count } from '#lib/v2/format.js';
  import { ROLE_LABEL, ROLE_TONE } from '#lib/v2/enums.js';
  import { KeyRound, Lock, ArrowLeftRight, CalendarDays } from '@lucide/svelte';
  import { isOn, labelOf } from '#lib/v2/modules.js';
  import { asInternalPath } from '#lib/utils/paths.js';
  import { DOCS_LEAD_ALERTS } from '#lib/v2/lead-alerts.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let p = $derived(data.profile);

  // Only the modules that are on: each row opens its module's page.
  let workRows = $derived(
    [
      { key: 'goals', path: '/goals', body: m.user_profile_goals_link_hint() },
      { key: 'timesheet', path: '/timesheet', body: m.user_profile_timesheet_link_hint() },
      { key: 'tasks', path: '/tasks', body: m.user_profile_tasks_link_hint() }
    ].filter((row) => isOn(data.modules, row.key))
  );
  let name = $derived(`${p.user_details.first_name} ${p.user_details.last_name}`.trim());

  // Editing name + phone. The backend stores one `name` on User, so the form
  // offers a single full-name field rather than the split the header renders.
  let editing = $state(false);
  let editName = $state('');
  let editPhone = $state('');

  function openEdit() {
    editName = name;
    editPhone = p.phone || '';
    editing = true;
  }

  const onEdit: SubmitFunction = ({ formData }) => {
    // Only send the field the person actually changed. The PATCH treats an
    // absent field as "leave it alone", so an untouched phone is not
    // re-validated, which matters because some seeded numbers carry an
    // extension the validator rejects, and re-sending one would block a plain
    // name change. Same rule the leads form uses for its owner select.
    if ((formData.get('name') ?? '') === name) formData.delete('name');
    if ((formData.get('phone') ?? '') === (p.phone || '')) formData.delete('phone');

    return async ({ result, update }) => {
      if (result.type === 'success') {
        editing = false;
        await update(); // reloads the profile with the saved values
      } else {
        await update({ reset: false }); // keep what they typed, show the message
      }
    };
  };

  // `form` is shared by both actions; the switch action tags its failures.
  let editError = $derived(
    form?.scope === 'switch' || form?.scope === 'alerts' ? '' : (form?.message ?? '')
  );
  let alertsError = $derived(form?.scope === 'alerts' ? (form?.message ?? '') : '');
  let alertsSaved = $derived(form?.scope === 'alerts' && form?.saved === true);
  let switchError = $derived(form?.scope === 'switch' ? (form?.message ?? '') : '');
</script>

<PageHeader title={name} record>
  {#snippet sub()}
    {m.user_profile_identity_summary({
      role: ROLE_LABEL[p.role],
      organisation: data.org.name,
      date: shortDate(p.joined_at)
    })}
  {/snippet}
  {#snippet actions()}
    {#if !editing}
      <button class="v2-btn v2-btn-primary" onclick={openEdit}
        >{m.user_profile_edit_details()}</button
      >
    {/if}
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-top:18px;padding-bottom:32px">
    <div class="v2-split">
      <div>
        <div class="v2-label" style="margin-bottom:10px">{m.user_profile_you()}</div>

        {#if editing}
          <form
            class="v2-card"
            method="POST"
            action="?/edit"
            use:enhance={onEdit}
            style="padding:17px 18px;margin-bottom:20px"
          >
            <div class="v2-field">
              <label for="f-name">{m.user_profile_full_name()}</label>
              <input
                id="f-name"
                name="name"
                class="v2-input"
                bind:value={editName}
                maxlength="255"
              />
            </div>
            <div class="v2-field" style="margin-top:12px">
              <label for="f-phone">{m.user_profile_phone()}</label>
              <input
                id="f-phone"
                name="phone"
                class="v2-input"
                bind:value={editPhone}
                placeholder="+44 20 7946 0100"
              />
              <p class="v2-hint">{m.user_profile_phone_hint()}</p>
            </div>
            {#if editError}
              <p class="v2-error" style="margin-top:10px">{editError}</p>
            {/if}
            <div style="display:flex;gap:8px;margin-top:16px">
              <button class="v2-btn v2-btn-primary" type="submit">{m.common_save()}</button>
              <button class="v2-btn" type="button" onclick={() => (editing = false)}
                >{m.common_cancel()}</button
              >
            </div>
          </form>
        {:else}
          <div class="v2-card" style="padding:17px 18px;margin-bottom:20px">
            <div style="display:flex;gap:13px;align-items:center;margin-bottom:16px">
              <Avatar {name} size={46} />
              <div style="min-width:0">
                <div style="font-weight:640;font-size:15px">{name}</div>
                <div class="v2-sub" style="font-size:12.5px">{p.user_details.email}</div>
              </div>
            </div>
            <dl class="v2-kv">
              <dt>{m.user_profile_phone()}</dt>
              <dd class="v2-num" style="font-size:12px">{p.phone || '—'}</dd>
              <dt>{m.user_profile_teams()}</dt>
              <dd>{p.teams.join(', ') || '—'}</dd>
              <dt>{m.user_profile_joined()}</dt>
              <dd>{shortDate(p.joined_at)}</dd>
              <dt>{m.user_profile_last_signed_in()}</dt>
              <dd>{relativeDays(p.last_login)}</dd>
            </dl>
          </div>
        {/if}

        <div class="v2-label" style="margin-bottom:10px">{m.user_profile_organisations()}</div>
        <div class="v2-card" style="overflow:hidden">
          {#each p.orgs as o (o.id)}
            <div class="v2-setting">
              <div class="v2-setting-body">
                <b>{o.name}</b>
                <span class="v2-sub" style="font-size:11.5px">
                  {o.role === 'ADMIN' ? m.user_profile_org_admin() : m.user_profile_org_member()}
                </span>
              </div>
              {#if o.is_current}
                <Pill tone="ink" dot>{m.user_profile_current()}</Pill>
              {:else}
                <!-- Switching org re-issues the token; it does not edit a field
                     on this page. The action swaps the cookies and reloads. -->
                <form method="POST" action="?/switchOrg" use:enhance class="v2-inline-form">
                  <input type="hidden" name="org_id" value={o.id} />
                  <button class="v2-btn v2-btn-sm" type="submit">
                    <ArrowLeftRight size={12} />{m.user_profile_switch()}
                  </button>
                </form>
              {/if}
            </div>
          {/each}
        </div>
        {#if switchError}
          <p class="v2-error" style="margin-top:9px">{switchError}</p>
        {/if}
        <p class="v2-sub" style="font-size:11.5px;margin-top:11px">
          {m.user_profile_switch_org_hint()}
        </p>
      </div>

      <div>
        <div class="v2-label" style="margin-bottom:10px">{m.user_profile_access()}</div>
        <div class="v2-card" style="overflow:hidden;margin-bottom:20px">
          <div class="v2-setting">
            <div class="v2-setting-body">
              <b>{m.user_profile_role()}</b>
              <!-- Displayed, never editable from here. -->
              <span class="v2-sub" style="font-size:11.5px">
                {m.user_profile_role_hint()}
              </span>
            </div>
            <Lock size={14} style="color:var(--v2-slate);flex:none" />
            <Pill tone={ROLE_TONE[p.role]}>{ROLE_LABEL[p.role]}</Pill>
          </div>
          <!-- /profile/tokens, not /settings/api-tokens. The settings page is
               the org-wide oversight list and 403s a member, so this count used
               to lead most of the people who clicked it to "Admins only". -->
          <a class="v2-setting" href={resolve('profile/tokens')}>
            <div class="v2-setting-body">
              <b>{m.user_profile_api_tokens()}</b>
              <span class="v2-sub" style="font-size:11.5px">
                {m.user_profile_tokens_hint()}
              </span>
            </div>
            <KeyRound size={14} style="color:var(--v2-slate);flex:none" />
            <span class="v2-num" style="font-size:13px;font-weight:600">
              {count(p.active_token_count)}
            </span>
          </a>
          {#if isOn(data.modules, 'tasks')}
            <a class="v2-setting" href={resolve('profile/calendar-feed')}>
              <div class="v2-setting-body">
                <b>{m.user_profile_calendar_feed()}</b>
                <span class="v2-sub" style="font-size:11.5px">
                  {m.user_profile_calendar_hint()}
                </span>
              </div>
              <CalendarDays size={14} style="color:var(--v2-slate);flex:none" />
            </a>
          {/if}
          <div class="v2-setting">
            <div class="v2-setting-body">
              <b>{m.user_profile_sign_in_method()}</b>
              <!-- It used to say "Google, on <email>", which is false for
                   anyone who signed in with an emailed code. Nothing in the
                   payload says which was used, so this states what holds for
                   both rather than guessing. -->
              <span class="v2-sub" style="font-size:11.5px">
                {m.user_profile_sign_in_hint({ email: p.user_details.email })}
              </span>
            </div>
          </div>
        </div>

        {#if isOn(data.modules, 'leads')}
          <div class="v2-label" style="margin-bottom:10px">{m.user_profile_alerts()}</div>
          <form
            class="v2-card"
            method="POST"
            action="?/alerts"
            use:enhance={() =>
              async ({ update }) =>
                update({ reset: false })}
            style="overflow:hidden;margin-bottom:20px"
          >
            <label class="v2-setting">
              <div class="v2-setting-body">
                <b>{m.user_profile_lead_alerts_by_email()}</b>
                <span class="v2-sub" style="font-size:11.5px">
                  {m.user_profile_lead_email_hint()}
                </span>
              </div>
              <input type="checkbox" name="lead_alerts_email" checked={p.lead_alerts_email} />
            </label>
            <label class="v2-setting">
              <div class="v2-setting-body">
                <b>{m.user_profile_lead_alerts_on_the_phone()}</b>
                <span class="v2-sub" style="font-size:11.5px">
                  {m.user_profile_lead_push_hint()}
                  <a href={DOCS_LEAD_ALERTS} target="_blank" rel="noopener noreferrer"
                    >{m.user_profile_read_more()}</a
                  >
                </span>
              </div>
              <input type="checkbox" name="lead_alerts_push" checked={p.lead_alerts_push} />
            </label>
            <div style="padding:12px 16px;display:flex;gap:10px;align-items:center">
              <button class="v2-btn v2-btn-primary" type="submit"
                >{m.user_profile_save_alerts()}</button
              >
              {#if alertsSaved}<span class="v2-sub" style="font-size:12px"
                  >{m.user_profile_saved()}</span
                >{/if}
              {#if alertsError}<span class="v2-error">{alertsError}</span>{/if}
            </div>
          </form>
        {/if}

        {#if workRows.length}
          <div class="v2-label" style="margin-bottom:10px">
            {m.user_profile_where_your_work_shows_up()}
          </div>
          <div class="v2-card" style="overflow:hidden">
            {#each workRows as row (row.key)}
              <a class="v2-setting" href={resolve(asInternalPath(row.path))}>
                <div class="v2-setting-body">
                  <b>{labelOf(data.modules, row.key)}</b>
                  <span class="v2-sub" style="font-size:11.5px">{row.body}</span>
                </div>
              </a>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  /* The Switch button sits in a form so it can POST; keep it laid out exactly
     as the bare button was (the row uses flex; the form must not add a box). */
  .v2-inline-form {
    display: contents;
  }
</style>
