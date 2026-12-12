<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  import { ChevronLeft } from '@lucide/svelte';
</script>

<a href={resolve('settings/automation')}><ChevronLeft size={13} />{m.automation_title()}</a>

<style>
  a {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
</style>
