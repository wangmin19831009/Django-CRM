<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import MergeCompare from '#lib/v2/components/MergeCompare.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.crm_accounts_merge_page_title()}</title>
</svelte:head>

<MergeCompare {data} {form} />
