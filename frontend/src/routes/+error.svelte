<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import '../app.css';
  import { page } from '$app/state';
  import ErrorPage from '#lib/components/ErrorPage.svelte';
</script>

<svelte:head>
  <title
    >{m.error_page_title({
      status: page.status,
      title: page.status === 404 ? m.error_not_found_title() : m.error_title()
    })}</title
  >
</svelte:head>

<main class="bg-background min-h-screen">
  <ErrorPage status={page.status} message={page.error?.message ?? ''} />
</main>
