<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import ProjectForm from '#lib/v2/components/ProjectForm.svelte';
  import { isOrgAdmin } from '#lib/admin.js';
  import { ChevronRight } from '@lucide/svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  /** Only a refused save carries per-field messages; a form that would not build has none. */
  let fieldErrors = $derived(
    form && 'fieldErrors' in form
      ? (form.fieldErrors as Record<string, string> | undefined)
      : undefined
  );
</script>

<PageHeader title={m.work_projects_new_project()} record center width="62ch">
  {#snippet crumb()}
    <a href={resolve('projects')}>{m.nav_projects()}</a>
    <ChevronRight size={12} />
    <span>{m.work_projects_new()}</span>
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <div class="v2-pad">
    {#if data.fromDeal}
      <p class="v2-sub note">
        {m.work_projects_deal_draft_hint({ name: data.fromDeal.name ?? '' })}
      </p>
    {:else if data.draftMissed}
      <p class="v2-sub note">
        {m.work_projects_deal_draft_failed()}
      </p>
    {/if}
    <ProjectForm
      action="?/create"
      submitLabel={m.work_projects_create_project()}
      values={data.values}
      typed={form?.values}
      error={form?.error}
      accounts={data.accounts}
      deals={data.deals}
      people={data.people}
      peopleFailed={data.peopleFailed}
      stored={data.stored}
      customFields={data.customFields}
      isAdmin={isOrgAdmin(data)}
      {fieldErrors}
      cancelHref={data.fromDeal?.id ? `/pipeline/${data.fromDeal.id}` : '/projects'}
    />
  </div>
</div>

<style>
  .note {
    max-width: 62ch;
    margin: 16px auto 0;
    font-size: 12.5px;
  }
</style>
