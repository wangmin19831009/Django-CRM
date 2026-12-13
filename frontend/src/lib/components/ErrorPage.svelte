<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  import { asInternalPath } from '#lib/utils/paths.js';
  import { goto } from '$app/navigation';
  import { Button } from '#lib/components/ui/button/index.js';
  import { ArrowLeft, Home, Compass, Users, Building2, BarChart3 } from '@lucide/svelte';

  type Props = {
    /** HTTP status code */
    status?: number;
    /** Localized message supplied by the app (optional) */
    localizedMessage?: string;
    /** Show the "Try one of these" panel (default true for 404) */
    showQuickLinks?: boolean;
  };

  let { status = 404, localizedMessage, showQuickLinks }: Props = $props();

  let isNotFound = $derived(status === 404);
  let showLinks = $derived(showQuickLinks ?? isNotFound);

  let title = $derived.by(() => {
    if (isNotFound) return m.error_page_not_found();
    if (status === 403) return m.error_forbidden_title();
    if (status === 401) return m.error_please_sign_in_to_continue();
    if (status >= 500) return m.error_generic();
    return m.error_unable_to_open_this_page();
  });

  let description = $derived.by(() => {
    if (localizedMessage) return localizedMessage;
    if (isNotFound) return m.error_missing_page_description();
    if (status === 403) return m.error_forbidden_description();
    if (status === 401) return m.error_session_expired();
    if (status >= 500) return m.error_server_description();
    return m.error_check_url();
  });

  const quickLinks = [
    { href: '/', label: m.error_dashboard(), icon: BarChart3 },
    { href: '/accounts', label: m.nav_accounts(), icon: Building2 },
    { href: '/contacts', label: m.nav_contacts(), icon: Users }
  ];

  function goBack() {
    if (typeof history !== 'undefined' && history.length > 1) history.back();
    else goto(resolve(''));
  }
</script>

<div class="flex min-h-[80vh] w-full items-center justify-center px-6 py-16">
  <div class="w-full max-w-xl text-center">
    <!-- Stylized status code -->
    <div class="relative mb-6 flex items-center justify-center">
      <div
        class="bg-primary/10 absolute inset-0 mx-auto h-32 w-32 rounded-full blur-3xl"
        aria-hidden="true"
      ></div>
      <div class="relative">
        <span
          class="text-primary block text-[7rem] leading-none font-bold tracking-tighter md:text-[9rem]"
          style="font-feature-settings: 'tnum';"
        >
          {status}
        </span>
      </div>
    </div>

    <!-- Headline + supporting copy -->
    <h1 class="text-foreground mb-3 text-2xl font-semibold tracking-tight md:text-3xl">
      {title}
    </h1>
    <p class="text-muted-foreground mx-auto mb-8 max-w-md text-base leading-relaxed">
      {description}
    </p>

    <!-- Primary actions -->
    <div class="flex flex-col items-center justify-center gap-3 sm:flex-row">
      <Button onclick={() => goto(resolve(''))} class="gap-2">
        <Home class="h-4 w-4" />
        {m.error_go_to_dashboard()}
      </Button>
      <Button variant="outline" onclick={goBack} class="gap-2">
        <ArrowLeft class="h-4 w-4" />
        {m.common_go_back()}
      </Button>
    </div>

    <!-- Quick links (404 only by default) -->
    {#if showLinks}
      <div class="mt-12">
        <div class="mb-4 flex items-center justify-center gap-2">
          <Compass class="text-muted-foreground h-4 w-4" />
          <span class="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            {m.error_try_one_of_these()}
          </span>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-2">
          {#each quickLinks as link (link.href)}
            <a
              href={resolve(asInternalPath(link.href))}
              class="border-border/60 bg-background hover:border-primary/40 hover:bg-accent hover:text-foreground text-muted-foreground inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors"
            >
              <link.icon class="h-3.5 w-3.5" />
              {link.label}
            </a>
          {/each}
        </div>
      </div>
    {/if}
  </div>
</div>
