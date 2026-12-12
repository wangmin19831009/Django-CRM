<script lang="ts">
  import { resolve } from '$app/paths';
  import '../../../app.css';
  import '#lib/v2/styles/v2.css';
  import { enhance, type SubmitFunction } from '$app/forms';

  import imgGoogle from '#lib/assets/images/google.svg';
  import imgLogo from '#lib/assets/images/logo.png';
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
        magicLinkError = result.data?.error || 'Something went wrong. Please try again.';
      } else if (!result) {
        magicLinkError = 'Something went wrong. Please try again.';
      }
    };
  };
</script>

<svelte:head>
  <title>Sign in · BottleCRM</title>
  <meta
    name="description"
    content="Sign in to BottleCRM to manage your contacts, deals, and grow your business."
  />
</svelte:head>

<div class="v2-root v2-auth">
  <div class="v2-auth-box">
    <a href={resolve('')} class="v2-auth-brand">
      <img src={imgLogo} alt="" />
      <b>BottleCRM</b>
    </a>

    <div class="v2-auth-card">
      <div class="v2-auth-head">
        <h1>Sign in</h1>
        <p>
          {data.eduplusEnabled
            ? 'Use your EduPlus account to open BottleCRM.'
            : "Welcome back. Choose how you'd like to continue."}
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
            <label for="tenant-code" class="font-semibold">School or organization code</label>
            <input
              id="tenant-code"
              type="text"
              name="tenant_code"
              class="v2-input min-h-11"
              value={form?.tenantCode ?? ''}
              required
              autocapitalize="none"
              spellcheck={false}
              aria-describedby={form?.error ? 'eduplus-error' : undefined}
            />
          </div>
          {#if form?.error}
            <div id="eduplus-error" class="v2-auth-note v2-auth-note-bad" role="alert">
              {form.error}
            </div>
          {/if}
          <button
            type="submit"
            class="v2-btn v2-btn-primary v2-btn-block min-h-11"
            disabled={isStarting}
          >
            {#if isStarting}
              <span class="v2-spin"></span>
              <span>Connecting to EduPlus…</span>
            {:else}
              Continue with EduPlus
            {/if}
          </button>
        </form>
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
            <span>Redirecting…</span>
          {:else}
            <img src={imgGoogle} alt="" class="v2-auth-gicon" />
            <span>Continue with Google</span>
          {/if}
        </a>

        <div class="v2-auth-divider">or</div>

        {#if magicLinkSent}
          <div class="v2-auth-note v2-auth-note-ok">
            <Check />
            <div>
              <b>Check your email.</b>
              <div style="font-weight:400;margin-top:2px">
                We sent a sign-in link. It expires in 10 minutes.
              </div>
            </div>
          </div>
        {:else}
          <form
            method="POST"
            use:enhance={handleMagicLink}
            style="display:flex;flex-direction:column;gap:9px"
          >
            <label for="email" class="v2-sr-only">Email address</label>
            <input
              id="email"
              type="email"
              name="email"
              class="v2-input"
              placeholder="you@company.com"
              required
              bind:value={email}
              disabled={isSendingLink}
            />
            <button type="submit" class="v2-btn v2-btn-block" disabled={isSendingLink}>
              {#if isSendingLink}
                <span class="v2-spin"></span>
                <span>Sending…</span>
              {:else}
                <Mail size={15} />
                <span>Continue with email</span>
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
        New here? Enter your email above to get started.
      </p>
    {/if}

    <div class="v2-auth-foot">
      <a href="https://bottlecrm.io/privacy-policy">Privacy</a>
      <span class="v2-auth-dot"></span>
      <a href="https://bottlecrm.io/terms-of-service">Terms</a>
      <span class="v2-auth-dot"></span>
      <a href="https://github.com/django-crm/Django-CRM" target="_blank" rel="noopener">GitHub</a>
    </div>
  </div>
</div>
