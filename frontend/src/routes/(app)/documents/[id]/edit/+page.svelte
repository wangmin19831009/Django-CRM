<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { resolve } from '$app/paths';
  import { untrack, tick } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { enhance } from '$app/forms';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import NextAction from '#lib/v2/components/NextAction.svelte';
  import { TriangleAlert, Users, Lock } from '@lucide/svelte';
  import type { PageProps, SubmitFunction } from './$types';

  let { data, form: result }: PageProps = $props();

  /**
   * Rename, archive, and re-share, the mutations that used to be reachable by
   * anyone a document was shared with. The page is only ever drawn for a writer
   * (owner or admin); the PUT enforces the same, so this is the UX side of the
   * `_may_write` fix.
   *
   * Replacing the file is optional and lives on this form rather than in a
   * second upload, because deleting and re-uploading was the only way to
   * correct a wrong file and it dropped every share the document had.
   * VALIDATION IS A UX HINT: the serializer requires a title and rejects a
   * duplicate within the org regardless of what this page allows.
   */
  // Seed once from the loaded document, or from a rejected submit's echoed
  // values. Read inside untrack so this captures the initial state without
  // subscribing the form fields to later `data` changes (there are none, an
  // edit page loads one document).
  const init = untrack(() => {
    const prev = result?.values;
    const doc = data.document;
    return {
      title: prev?.title ?? doc?.title ?? '',
      status: prev?.status ?? doc?.status ?? 'active',
      shared_to: (prev?.shared_to ?? doc?.shared_to ?? []).map(String),
      teams: (prev?.teams ?? doc?.teams ?? []).map(String)
    };
  });

  let title = $state(init.title);
  let status = $state(init.status);
  // SvelteSet is reactive on mutation, so the checkboxes and the reach line
  // update on `.add()`/`.delete()` without reassigning the whole set.
  let sharedTo = new SvelteSet(init.shared_to);
  let sharedTeams = new SvelteSet(init.teams);

  // Shown back to the reader so a replacement is a deliberate act, not a
  // silent one. Empty means the stored file is kept.
  let newFileName = $state('');

  function onFile(ev: Event) {
    const input = ev.currentTarget as HTMLInputElement;
    newFileName = input.files?.[0]?.name ?? '';
  }

  let touched = $state({} as Record<string, boolean>);
  let submitted = $state(false);
  let confirmingDelete = $state(false);

  let errors = $derived.by(() => {
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = m.docs_manage_title_required();
    return e;
  });

  let valid = $derived(Object.keys(errors).length === 0);
  const show = (field: string) => (touched[field] || submitted) && errors[field];

  let reach = $derived(sharedTo.size + sharedTeams.size);

  // The stored shares that have a checkbox, posted back as `*_original` so the
  // save action can tell "sharing left alone" (a PATCH that keeps every share)
  // from "sharing changed" (a PUT). From the stored document, never from a
  // rejected submit's echo, so a retry still compares against the record.
  let originalShares = $derived.by(() => {
    const active = new Set((data.people ?? []).map((p) => String(p.id)));
    return (data.document?.shared_to ?? []).map(String).filter((id) => active.has(id));
  });
  let originalTeams = $derived.by(() => {
    const known = new Set((data.teams ?? []).map((t) => String(t.id)));
    return (data.document?.teams ?? []).map(String).filter((id) => known.has(id));
  });
  // Shares with no checkbox (people deactivated since, as the picker lists
  // active people only) are posted back as both `shared_to` and
  // `shared_to_original`, so a PUT keeps them and they never count as a change.
  let keptShares = $derived((data.document?.kept_shares ?? []).map(String));
  // Not counted when the list failed to load, when everybody would look inactive.
  let inactiveShares = $derived(data.options_failed ? 0 : keptShares.length);

  function toggle(set: SvelteSet<string>, id: string) {
    if (set.has(id)) set.delete(id);
    else set.add(id);
  }

  const check: SubmitFunction = async ({ cancel }) => {
    submitted = true;
    if (!valid) {
      cancel();
      await tick();
      const first: HTMLElement | null = document.querySelector('[aria-invalid="true"]');
      first?.focus();
    }
  };
</script>

{#if !data.can_edit}
  <PageHeader title={m.docs_manage_heading()}>
    {#snippet crumb()}<a href={resolve('documents')}>{m.nav_documents()}</a> ›{/snippet}
  </PageHeader>
  <div class="v2-pad" style="padding-top:40px">
    <NextAction label={m.docs_manage_edit_restricted()} text={m.docs_manage_restriction_detail()} />
  </div>
{:else}
  <PageHeader title={m.docs_manage_heading()} center>
    {#snippet crumb()}<a href={resolve('documents')}>{m.nav_documents()}</a> ›{/snippet}
    {#snippet sub()}{data.document.title}{/snippet}
  </PageHeader>

  <div class="v2-scroll v2-pad" style="padding-top:18px">
    <form
      class="v2-form"
      method="POST"
      action="?/save"
      enctype="multipart/form-data"
      use:enhance={check}
      novalidate
    >
      {#if result?.error}
        <div
          class="v2-next"
          style="background:color-mix(in srgb, var(--v2-rust) 9%, transparent);border-color:color-mix(in srgb, var(--v2-rust) 28%, transparent);margin-bottom:18px"
          role="alert"
        >
          <TriangleAlert size={17} style="color:var(--v2-rust);flex:none" />
          <div class="v2-next-body">
            <div style="font-weight:600">{m.docs_manage_server_refusal()}</div>
            <div class="v2-sub" style="margin-top:2px">{result.error}</div>
          </div>
        </div>
      {/if}

      <div class="v2-field">
        <label for="f-title">{m.docs_form_title()}</label>
        <input
          id="f-title"
          name="title"
          class="v2-input"
          bind:value={title}
          onblur={() => (touched.title = true)}
          aria-invalid={show('title') ? 'true' : undefined}
          aria-describedby={show('title') ? 'e-title' : undefined}
        />
        {#if show('title')}<p class="v2-error" id="e-title">{errors.title}</p>{/if}
      </div>

      <!-- Replacing the file keeps the record, and so keeps its shares. Doing
           this by deleting and re-uploading was the only way before, and it
           silently dropped everyone the document was shared with. -->
      <div class="v2-field">
        <label for="f-file">{m.docs_form_file()}</label>
        <p class="v2-input v2-file-static">{data.document.document_file}</p>
        <input
          id="f-file"
          name="document_file"
          class="v2-input v2-file"
          type="file"
          onchange={onFile}
          aria-describedby="h-file"
          style="margin-top:8px"
        />
        <p class="v2-hint" id="h-file">
          {newFileName
            ? m.docs_manage_replacing_with({ name: newFileName })
            : m.docs_manage_replacement_hint()}
        </p>
      </div>

      <div class="v2-field">
        <label for="f-status">{m.common_status()}</label>
        <select id="f-status" name="status" class="v2-input" bind:value={status}>
          <option value="active">{m.docs_manage_status_active()}</option>
          <option value="inactive">{m.docs_manage_status_archived()}</option>
        </select>
      </div>

      <fieldset class="v2-field share">
        <legend>{m.docs_sharing_access()}</legend>
        <p class="v2-hint" style="margin-top:0">
          {#if reach === 0}
            <span class="unshared"><Lock size={11} /> {m.docs_manage_private()}</span>
          {:else}
            {#each messageParts(({ count }) => m.docs_sharing_access_summary( { count } ), 'count') as part, position (position)}
              {#if typeof part === 'string'}{part}
              {:else}<span class="v2-num">{reach}</span>
              {/if}
            {/each}
            {m.docs_sharing_plus_admins()}
          {/if}
        </p>

        {#if data.options_failed}
          <p class="v2-hint" role="alert">
            {m.docs_manage_sharing_unavailable()}
          </p>
        {/if}

        {#if data.people?.length}
          <div class="share-label">{m.docs_sharing_people()}</div>
          <div class="share-grid">
            {#each data.people as p (p.id)}
              <label class="share-opt">
                <input
                  type="checkbox"
                  name="shared_to"
                  value={p.id}
                  checked={sharedTo.has(String(p.id))}
                  onchange={() => toggle(sharedTo, String(p.id))}
                />
                <span>{p.name}</span>
              </label>
            {/each}
          </div>
        {/if}

        {#if data.teams?.length}
          <div class="share-label"><Users size={12} /> {m.docs_sharing_teams()}</div>
          <div class="share-grid">
            {#each data.teams as t (t.id)}
              <label class="share-opt">
                <input
                  type="checkbox"
                  name="teams"
                  value={t.id}
                  checked={sharedTeams.has(String(t.id))}
                  onchange={() => toggle(sharedTeams, String(t.id))}
                />
                <span>{t.name}</span>
              </label>
            {/each}
          </div>
        {/if}

        {#if inactiveShares > 0}
          <p class="v2-hint">
            {m.docs_sharing_inactive({ count: inactiveShares })}
          </p>
        {/if}

        {#each keptShares as id (id)}
          <input type="hidden" name="shared_to" value={id} />
          <input type="hidden" name="shared_to_original" value={id} />
        {/each}
        {#each originalShares as id (id)}
          <input type="hidden" name="shared_to_original" value={id} />
        {/each}
        {#each originalTeams as id (id)}
          <input type="hidden" name="teams_original" value={id} />
        {/each}
      </fieldset>

      <div style="display:flex;gap:8px;align-items:center;margin-top:22px">
        <button class="v2-btn v2-btn-primary" type="submit">{m.docs_form_save_changes()}</button>
        <a class="v2-btn" href={resolve('documents')}>{m.common_cancel()}</a>
      </div>
    </form>

    <!-- Delete sits apart from the save form and behind an inline confirm, so a
         mis-click cannot destroy a document for everyone, no blocking browser
         dialog, just a second, deliberate button. -->
    <div
      style="margin-top:26px;padding-top:18px;border-top:1px solid var(--v2-line-soft);max-width:640px"
    >
      {#if !confirmingDelete}
        <button
          class="v2-btn"
          type="button"
          style="color:var(--v2-rust)"
          onclick={() => (confirmingDelete = true)}>{m.docs_manage_delete_button()}</button
        >
        <p class="v2-sub" style="font-size:12px;margin-top:8px">
          {m.docs_manage_archive_vs_delete()}
        </p>
      {:else}
        <form method="POST" action="?/delete" use:enhance>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <span class="v2-sub" style="font-size:13px"
              >{m.docs_manage_delete_question({ title: data.document.title })}</span
            >
            <button class="v2-btn v2-btn-primary" type="submit" style="background:var(--v2-rust)"
              >{m.docs_manage_delete_confirm()}</button
            >
            <button class="v2-btn" type="button" onclick={() => (confirmingDelete = false)}
              >{m.docs_form_keep()}</button
            >
          </div>
        </form>
      {/if}
    </div>
  </div>
{/if}

<style>
  .share {
    border: 1px solid var(--v2-line-soft);
    border-radius: 8px;
    padding: 14px 16px;
  }
  .share legend {
    font-weight: 600;
    padding: 0 6px;
  }
  .unshared {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--v2-clay);
  }
  .share-label {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--v2-slate);
    margin: 12px 0 6px;
  }
  .share-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 14px;
  }
  @media (max-width: 560px) {
    .share-grid {
      grid-template-columns: 1fr;
    }
  }
  .share-opt {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    cursor: pointer;
  }
  .share-opt input {
    flex: none;
  }
  .v2-file-static {
    font-family: var(--v2-mono);
    font-size: 12px;
    color: var(--v2-slate);
    margin: 0;
  }
</style>
