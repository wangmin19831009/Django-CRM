<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import LanguageSelector from '#lib/v2/components/LanguageSelector.svelte';
  import { resolve } from '$app/paths';
  import '../../../app.css';
  import '#lib/v2/styles/v2.css';
  import { enhance, type SubmitFunction } from '$app/forms';

  import imgGoogle from '#lib/assets/images/google.svg';
  import { Mail, Check } from '@lucide/svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let isLoading = $state(false);
  let isStarting = $state(false);
  let email = $state('');
  let magicLinkSent = $state(false);
  let isSendingLink = $state(false);
  let magicLinkError = $state('');

  function handleGoogleLogin() {
    isLoading = true;
  }

  const handleMagicLink: SubmitFunction<Record<string, unknown>, { error?: string }> = () => {
    isSendingLink = true;
    magicLinkError = '';
    return async ({ result }) => {
      isSendingLink = false;
      if (result?.type === 'success') {
        magicLinkSent = true;
      } else if (result?.type === 'failure') {
        magicLinkError = result.data?.error || m.error_try_again();
      } else if (!result) {
        magicLinkError = m.error_try_again();
      }
    };
  };
</script>

<svelte:head>
  <title>{m.auth_login_title()}</title>
  <meta name="description" content={m.auth_login_description()} />
</svelte:head>

<div class="v2-root v2-auth">
  <div class="v2-auth-box">
    <a href={resolve('')} class="v2-auth-brand">
      <b>{m.common_brand()}</b>
    </a>

    <div class="v2-auth-card">
      <div class="v2-auth-head">
        <h1>
          {data.eduplusEnabled
            ? m.auth_eduplus_welcome({ brand: m.common_brand() })
            : m.auth_sign_in()}
        </h1>
        <p>
          {data.eduplusEnabled ? m.auth_eduplus_intro() : m.auth_welcome()}
        </p>
      </div>

      {#if data.eduplusEnabled}
        <form
          method="POST"
          class="grid gap-3"
          use:enhance={() => {
            isStarting = true;
            return async ({ update }) => {
              try {
                await update();
              } finally {
                isStarting = false;
              }
            };
          }}
        >
          <div class="grid gap-1.5">
            <label for="tenant-code" class="font-semibold">{m.auth_tenant_code()}</label>
            <input
              id="tenant-code"
              type="text"
              name="tenant_code"
              class="v2-input min-h-11"
              value={form?.tenantCode ?? ''}
              required
              autocapitalize="none"
              spellcheck={false}
              aria-describedby={form?.error
                ? 'eduplus-error eduplus-code-help'
                : 'eduplus-code-help'}
            />
          </div>
          {#if form?.error}
            <div id="eduplus-error" class="v2-auth-note v2-auth-note-bad" role="alert">
              {form.error}
            </div>
          {/if}
          <button
            type="submit"
            class="v2-btn v2-btn-primary v2-btn-block v2-auth-action"
            disabled={isStarting}
          >
            {#if isStarting}
              <span class="v2-spin"></span>
              <span>{m.auth_eduplus_connecting()}</span>
            {:else}
              {m.auth_eduplus_continue()}
            {/if}
          </button>
        </form>
        <div id="eduplus-code-help" class="mt-5 border-t border-[var(--v2-line)] pt-4">
          <p class="font-semibold">{m.auth_eduplus_code_help_title()}</p>
          <p class="v2-sub mt-1 leading-normal">{m.auth_eduplus_code_help()}</p>
        </div>
      {:else}
        <!-- Primary path. Google's mark keeps a white tile so it stays legible on
           Ember; the whole button is the one Ember action on this screen. -->
        <a
          href={data.google_url}
          rel="external"
          onclick={handleGoogleLogin}
          class="v2-btn v2-btn-primary v2-btn-block"
          style:pointer-events={isLoading ? 'none' : null}
          style:opacity={isLoading ? '0.85' : null}
        >
          {#if isLoading}
            <span class="v2-spin"></span>
            <span>{m.auth_redirecting()}</span>
          {:else}
            <img src={imgGoogle} alt="" class="v2-auth-gicon" />
            <span>{m.auth_continue_with_google()}</span>
          {/if}
        </a>

        <div class="v2-auth-divider">{m.auth_or()}</div>

        {#if magicLinkSent}
          <div class="v2-auth-note v2-auth-note-ok">
            <Check />
            <div>
              <b>{m.auth_check_your_email()}</b>
              <div style="font-weight:400;margin-top:2px">
                {m.auth_link_expiry()}
              </div>
            </div>
          </div>
        {:else}
          <form
            method="POST"
            use:enhance={handleMagicLink}
            style="display:flex;flex-direction:column;gap:9px"
          >
            <label for="email" class="v2-sr-only">{m.auth_email_address()}</label>
            <input
              id="email"
              type="email"
              name="email"
              class="v2-input"
              placeholder={m.auth_email_placeholder()}
              required
              bind:value={email}
              disabled={isSendingLink}
            />
            <button type="submit" class="v2-btn v2-btn-block" disabled={isSendingLink}>
              {#if isSendingLink}
                <span class="v2-spin"></span>
                <span>{m.auth_sending()}</span>
              {:else}
                <Mail size={15} />
                <span>{m.auth_continue_with_email()}</span>
              {/if}
            </button>
          </form>
          {#if magicLinkError}
            <div class="v2-auth-note v2-auth-note-bad" style="margin-top:11px">
              <span>{magicLinkError}</span>
            </div>
          {/if}
        {/if}
      {/if}
    </div>

    {#if !data.eduplusEnabled}
      <p class="v2-sub" style="text-align:center;margin:14px 0 0">
        {m.auth_new_user()}
      </p>
    {/if}

    <LanguageSelector />
    <div class="v2-auth-foot" class:v2-auth-foot-touch={data.eduplusEnabled}>
      <a href="https://bottlecrm.io/privacy-policy">{m.auth_privacy()}</a>
      <span class="v2-auth-dot"></span>
      <a href="https://bottlecrm.io/terms-of-service">{m.auth_terms()}</a>
      <span class="v2-auth-dot"></span>
      <a href="https://github.com/django-crm/Django-CRM" target="_blank" rel="noopener"
        >{m.auth_github()}</a
      >
    </div>
  </div>
</div>
