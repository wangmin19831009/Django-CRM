<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  import '#lib/v2/styles/v2.css';
  import imgLogo from '#lib/assets/images/logo.png';

  let { status, error }: { status: number; error: string } = $props();
</script>

<svelte:head>
  <title>{status === 403 ? m.auth_denied_document_title() : m.auth_sign_in_document_title()}</title>
</svelte:head>

<main class="v2-root v2-auth">
  <div class="v2-auth-box">
    <div class="v2-auth-brand">
      <img src={imgLogo} alt="" />
      <b>{m.common_brand()}</b>
    </div>
    <div class="v2-auth-card">
      <div class="v2-auth-head">
        <h1>{status === 403 ? m.auth_access_denied() : m.auth_could_not_sign_in()}</h1>
        <p>{error}</p>
      </div>
      <a href={resolve('login')} class="v2-btn v2-btn-primary v2-btn-block min-h-11"
        >{m.auth_back_sign_in()}</a
      >
    </div>
  </div>
</main>
