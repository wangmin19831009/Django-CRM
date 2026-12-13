<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  import '../../../app.css';
  import '#lib/v2/styles/v2.css';
  import { Building2, Check, LogOut, Plus, ChevronRight } from '@lucide/svelte';
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  let orgs = $derived(data.orgs);

  let loading = $state(false);
  let selectedOrgId = $state<string | null>(null);
</script>

<svelte:head>
  <title>{m.user_org_choose_title()}</title>
</svelte:head>

<div class="v2-root v2-auth">
  <div class="v2-auth-box">
    <a href={resolve('')} class="v2-auth-brand">
      <b>{m.common_brand()}</b>
    </a>

    <div class="v2-auth-card">
      <div class="v2-auth-head">
        <h1>{m.user_org_choose_an_organisation()}</h1>
        <p>
          {orgs.length
            ? m.user_org_choose_workspace_hint()
            : data.canCreateOrg
              ? m.user_org_first_workspace_hint()
              : m.user_org_no_access_hint()}
        </p>
      </div>

      {#if form?.error}
        <p class="v2-auth-note v2-auth-note-bad mb-3" role="alert">{form.error}</p>
      {/if}

      {#if orgs.length > 0}
        <div class="grid gap-2">
          {#each orgs as org (org.id)}
            {@const current = org.id === data.currentOrgId}
            <form
              method="POST"
              action="?/selectOrg"
              use:enhance={() => {
                loading = true;
                selectedOrgId = org.id;
                return async ({ update }) => {
                  await update();
                  loading = false;
                  selectedOrgId = null;
                };
              }}
            >
              <input type="hidden" name="org_id" value={org.id} />
              <button
                type="submit"
                class="v2-auth-org"
                disabled={loading}
                aria-current={current ? 'true' : undefined}
              >
                <span
                  class="v2-mark"
                  aria-hidden="true"
                  style="width:30px;height:30px;border-radius:8px;font-size:13px"
                >
                  {org.name?.slice(0, 1)?.toUpperCase() || '?'}
                </span>
                <span class="v2-auth-org-body">
                  <b>{org.name}</b>
                  <span class="v2-sub" style="display:block;text-transform:capitalize">
                    {org.role === 'ADMIN'
                      ? m.enum_role_admin()
                      : org.role === 'USER'
                        ? m.user_org_role_user()
                        : m.user_org_role_member()}
                  </span>
                  {#if current}
                    <span class="v2-sub">{m.user_org_current()}</span>
                  {/if}
                </span>
                {#if loading && selectedOrgId === org.id}
                  <span class="v2-spin"></span>
                {:else if current}
                  <Check aria-hidden="true" />
                {:else}
                  <ChevronRight aria-hidden="true" />
                {/if}
              </button>
            </form>
          {/each}
        </div>

        {#if data.canCreateOrg}
          <a href={resolve('org/new')} class="v2-auth-add">
            <Plus />
            {m.user_org_create_new_organisation()}
          </a>
        {/if}
      {:else}
        <div class="v2-state" style="padding:22px 0 8px">
          <div class="v2-state-icon"><Building2 size={22} /></div>
          <h3>{m.user_org_no_organisations_yet()}</h3>
          {#if data.canCreateOrg}
            <p>{m.user_org_empty_org_hint()}</p>
            <a href={resolve('org/new')} class="v2-btn v2-btn-primary">
              <Plus size={15} />
              {m.user_org_create_organisation()}
            </a>
          {/if}
        </div>
      {/if}
    </div>

    <div class="v2-auth-foot v2-auth-foot-touch">
      <a href={resolve('logout')} style="display:inline-flex;align-items:center;gap:5px">
        <LogOut size={13} />
        {m.nav_sign_out()}
      </a>
    </div>
  </div>
</div>
