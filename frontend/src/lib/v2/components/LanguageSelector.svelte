<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { Languages, Check, ChevronDown } from '@lucide/svelte';
  import { getLocale, locales, type Locale } from '#lib/paraglide/runtime.js';
  import { m } from '#lib/paraglide/messages.js';

  const names: Record<Locale, string> = {
    en: 'English',
    'zh-CN': '简体中文',
    'zh-TW': '繁體中文',
    ja: '日本語',
    ko: '한국어'
  };
  const current = getLocale();
</script>

<details class="language">
  <summary>
    <Languages size={16} />
    <span class="v2-sr-only">{m.common_language()}</span>
    {names[current]}
    <ChevronDown size={14} />
  </summary>
  <form method="POST" action={resolve('login/preferences/language')} data-sveltekit-reload>
    <input type="hidden" name="returnTo" value={page.url.pathname + page.url.search} />
    {#each locales as locale (locale)}
      <button
        type="submit"
        name="locale"
        value={locale}
        lang={locale}
        aria-pressed={locale === current}
      >
        {names[locale]}
        {#if current === locale}<Check size={15} />{/if}
      </button>
    {/each}
  </form>
</details>

<style>
  .language {
    font-size: 13px;
    max-width: 14rem;
    margin: 0 auto;
  }
  summary,
  button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    border-radius: var(--v2-radius);
    cursor: pointer;
    list-style: none;
  }
  :global(.v2-nav-foot) .language {
    max-width: none;
  }
  :global(.v2-nav-foot) summary {
    justify-content: flex-start;
    padding: 0 8px;
    gap: 9px;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary:hover,
  button:hover,
  button[aria-pressed='true'] {
    background: var(--v2-hover);
  }
  form {
    padding: 4px;
    border: 1px solid var(--v2-line);
    border-radius: var(--v2-radius);
    background: var(--v2-card);
  }
</style>
