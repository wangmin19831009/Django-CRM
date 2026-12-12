<script lang="ts">
  import '../../../../../app.css';
  import EduPlusSignInError from '#lib/components/EduPlusSignInError.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<EduPlusSignInError status={data.status} error={data.error} />
