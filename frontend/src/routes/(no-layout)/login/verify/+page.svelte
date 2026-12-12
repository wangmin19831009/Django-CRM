<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  import '../../../../app.css';
  import '#lib/v2/styles/v2.css';
  import imgLogo from '#lib/assets/images/logo.png';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const error = $derived(form?.error ?? data.error);
  let submitting = $state(false);
</script>

<svelte:head>
  <title>{m.auth_login_title()}</title>
  <!-- same-origin, not no-referrer: under no-referrer the browser sends
       `Origin: null` on the form POST, and SvelteKit's CSRF check refuses it
       as cross-site (403). same-origin still keeps the token in this URL out of
       any Referer sent to another site. -->
  <meta name="referrer" content="same-origin" />
</svelte:head>

<div class="v2-root v2-auth">
  <div class="v2-auth-box">
    <a href={resolve('')} class="v2-auth-brand">
      <img src={imgLogo} alt="" />
      <b>{m.common_brand()}</b>
    </a>

    <div class="v2-auth-card" style="text-align:center">
      {#if error}
        <div class="v2-auth-head" style="margin-bottom:16px">
          <h1>{m.auth_link_expired_or_invalid()}</h1>
          <p>{error}</p>
        </div>
        <a href={resolve('login')} class="v2-btn v2-btn-block">{m.auth_back_sign_in()}</a>
      {:else}
        <div class="v2-auth-head" style="margin-bottom:16px">
          <h1>{m.auth_verify_title()}</h1>
          <p>{m.auth_verify_prompt()}</p>
        </div>
        <!-- A plain submit, never an automatic one: see +page.server.ts. No
             `action` attribute, so it posts back to this URL, token included. -->
        <form method="POST" onsubmit={() => (submitting = true)}>
          <button type="submit" class="v2-btn v2-btn-primary v2-btn-block" disabled={submitting}>
            {#if submitting}
              <span class="v2-spin"></span>
              <span>{m.auth_signing_in()}</span>
            {:else}
              <span>{m.auth_verify_continue()}</span>
            {/if}
          </button>
        </form>
      {/if}
    </div>
  </div>
</div>
