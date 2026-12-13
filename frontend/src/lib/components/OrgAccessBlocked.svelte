<script lang="ts">
  import { resolve } from '$app/paths';
  import { Lock } from '@lucide/svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import { m } from '#lib/paraglide/messages.js';

  let { hasOtherOrgs = false }: { hasOtherOrgs?: boolean } = $props();
</script>

<div class="flex min-h-screen items-center justify-center px-6 py-12">
  <div class="w-full max-w-md text-center">
    <Lock size={28} class="text-primary mx-auto mb-5" aria-hidden="true" />
    <h1 class="text-foreground mb-3 text-2xl font-semibold tracking-tight text-balance">
      {m.error_org_access_paused()}
    </h1>
    <p class="text-muted-foreground mb-7 leading-relaxed">
      {m.error_org_access_paused_description()}
    </p>
    <div class="flex flex-col justify-center gap-3 sm:flex-row">
      {#if hasOtherOrgs}
        <Button href={resolve('org')} class="min-h-11">{m.user_org_choose_an_organisation()}</Button
        >
      {/if}
      <Button
        href={resolve('logout')}
        variant="outline"
        class="min-h-11"
        data-sveltekit-preload-data="false"
      >
        {m.nav_sign_out()}
      </Button>
    </div>
  </div>
</div>
