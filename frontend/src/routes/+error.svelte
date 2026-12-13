<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import '../app.css';
  import { page } from '$app/state';
  import { isOrgAccessCode } from '#lib/v2/org-access.js';
  import OrgAccessBlocked from '#lib/components/OrgAccessBlocked.svelte';
  import ErrorPage from '#lib/components/ErrorPage.svelte';

  let blocked = $derived(page.status === 403 && isOrgAccessCode(page.error?.code));
</script>

<svelte:head>
  <title
    >{blocked
      ? m.error_org_access_paused()
      : page.status === 404
        ? m.error_not_found_document_title({ status: page.status })
        : m.error_document_title({ status: page.status })}</title
  >
</svelte:head>

<main class="bg-background min-h-screen">
  {#if blocked}
    <OrgAccessBlocked hasOtherOrgs={page.error?.hasOtherOrgs} />
  {:else}
    <ErrorPage status={page.status} localizedMessage={page.error?.localizedMessage} />
  {/if}
</main>
