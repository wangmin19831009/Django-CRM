<script lang="ts">
  import { resolve } from '$app/paths';
  import '#lib/v2/styles/v2.css';
  import imgLogo from '#lib/assets/images/logo.png';

  let { status, error }: { status: number; error: string } = $props();
</script>

<svelte:head>
  <title>{status === 403 ? 'Access denied' : 'Sign in'} · BottleCRM</title>
</svelte:head>

<main class="v2-root v2-auth">
  <div class="v2-auth-box">
    <div class="v2-auth-brand">
      <img src={imgLogo} alt="" />
      <b>BottleCRM</b>
    </div>
    <div class="v2-auth-card">
      <div class="v2-auth-head">
        <h1>{status === 403 ? 'Access denied' : 'Could not sign in'}</h1>
        <p>{error}</p>
      </div>
      <a href={resolve('login')} class="v2-btn v2-btn-primary v2-btn-block min-h-11"
        >Back to sign in</a
      >
    </div>
  </div>
</main>
