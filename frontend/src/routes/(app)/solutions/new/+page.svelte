<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  /**
   * New knowledge-base article.
   *
   * ── TWO SWITCHES, NOT ONE ────────────────────────────────────────────────
   * `cases.Solution` carries `status` (draft → reviewed → approved) AND a
   * separate `is_published` boolean, and they answer different questions:
   * status is "has a human checked this", published is "can a customer read
   * it". The list page exists partly to surface the row where they disagree,
   * approved and still not released.
   *
   * Publishing reaches a customer. An approved, published article is readable
   * by any signed-in portal contact in the org and is suggested to them while
   * they file a ticket, so releasing one is a decision about people outside
   * the company. See `PortalBaseView._published_articles`.
   *
   * ── WHERE THE MOCK WAS WRONG ─────────────────────────────────────────────
   * This form used to offer both switches freely and told the writer that a
   * published draft was "allowed, and sometimes right, but it is a choice,
   * not an accident". It was neither: `Solution.publish()` has always refused
   * it, and the serializer now refuses it on every path in. The old page could
   * say that because it never submitted anything.
   *
   * What is true is narrower and more useful, so the form says that instead:
   * publishing needs an approval, approving is somebody else's job, and a
   * writer's article starts as a draft. The publish switch only appears for
   * an admin. For anyone else it would be a control that answers 403.
   *
   * ── WHAT THIS FORM DOES NOT SET ──────────────────────────────────────────
   * `org` and `created_by` are server-derived; `case_count` is an aggregate
   * over the Case M2M and belongs to the database. None of the three appear
   * here, and the API rejects all three from the request body.
   */
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import { SOLUTION_STATUS, SOLUTION_STATUS_LABEL } from '#lib/v2/enums.js';
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import { ChevronLeft, Eye, EyeOff } from '@lucide/svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  // `untrack` so a revalidation cannot overwrite what somebody has typed.
  // These are read once, on purpose. `update({ reset: false })` below is what
  // keeps a rejected save's words in the boxes.
  let title = $state(untrack(() => form?.values?.title ?? ''));
  let description = $state(untrack(() => form?.values?.description ?? ''));
  let status = $state(untrack(() => form?.values?.status ?? 'draft'));
  let isPublished = $state(untrack(() => Boolean(form?.values?.is_published)));
  let saving = $state(false);

  /**
   * Statuses this writer may actually set. `approved` is an admin act. See
   * `cases/kb_access.py`, so for everybody else it is not in the list rather
   * than in the list and rejected.
   */
  let statuses = $derived(
    data.canRelease ? SOLUTION_STATUS : SOLUTION_STATUS.filter((s) => s !== 'approved')
  );

  let ready = $derived(title.trim().length > 3 && description.trim().length > 20);

  /**
   * The combination, in words. Three reachable states, and each one puts the
   * article somewhere different, which is why the two flags cannot be
   * collapsed into a single "publish" toggle.
   */
  let consequence = $derived.by(() => {
    if (isPublished && status === 'approved')
      return { tone: 'moss', text: m.support_solutions_live_for_customers_to_read_and_suggested() };
    if (isPublished)
      return {
        tone: 'clay',
        text: m.support_solutions_this_will_be_refused_an_article_has()
      };
    if (status === 'approved')
      return {
        tone: 'clay',
        text: m.support_solutions_checked_but_no_customer_can_read_it()
      };
    return {
      tone: 'slate',
      text: m.support_solutions_internal_only_agents_can_still_search_for()
    };
  });
</script>

<PageHeader title={m.support_solutions_new_article()} center width="760px">
  {#snippet crumb()}
    <a href={resolve('solutions')}><ChevronLeft size={13} />{m.nav_knowledge_base()}</a>
  {/snippet}
  {#snippet sub()}
    {m.support_solutions_write_the_answer_once_attach_it_to()}
  {/snippet}
  {#snippet actions()}
    <a class="v2-btn" href={resolve('solutions')}>{m.common_cancel()}</a>
    <button
      class="v2-btn v2-btn-primary"
      type="submit"
      form="article-form"
      disabled={!ready || saving}
    >
      {saving ? m.common_saving() : m.support_solutions_save_article()}
    </button>
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <form
    id="article-form"
    method="POST"
    action="?/create"
    use:enhance={() => {
      saving = true;
      return async ({ update }) => {
        saving = false;
        // `reset: false` so a rejected save comes back with the words still
        // in the textarea. Retyping an article because the title was three
        // characters long is not a thing to ask of anybody.
        await update({ reset: false });
      };
    }}
  >
    <div
      class="v2-pad"
      style="padding-top:18px;padding-bottom:32px;max-width:760px;margin-left:auto;margin-right:auto"
    >
      {#if form?.error}
        <p style="color:var(--v2-rust);font-size:12.5px;margin:0 0 14px">{form.error}</p>
      {/if}

      <div class="v2-card" style="padding:18px 20px">
        <label class="f">
          <span>{m.support_solutions_title()}</span>
          <input
            name="title"
            bind:value={title}
            placeholder={m.support_solutions_fixing_an_sso_login_loop_after_an()}
          />
          <!-- The title is what an agent scans in a list of forty under time
               pressure, so the guidance is about scanning, not SEO. -->
          <em>{m.support_solutions_say_the_symptom_the_way_a_customer()}</em>
        </label>

        <label class="f" style="margin-top:18px">
          <span>{m.support_solutions_answer()}</span>
          <textarea
            name="description"
            rows="9"
            bind:value={description}
            placeholder={m.support_solutions_what_is_happening_why_and_the_steps()}></textarea>
          <em>
            {#if description.trim().length && description.trim().length <= 20}
              {m.support_solutions_a_few_more_words_this_is_the()}
            {:else}
              {m.support_solutions_this_is_pasted_into_replies_as_is_so_write_it_to()}
            {/if}
          </em>
        </label>
      </div>

      {#if data.tags.length > 0}
        <div class="v2-card" style="padding:18px 20px;margin-top:14px">
          <div class="v2-label" style="margin-bottom:4px">{m.common_tags()}</div>
          <!-- Tag names are internal. They file the article for agents and
               drive "related articles" in the portal, but the portal never
               prints them: this org's vocabulary includes things like "At
               Risk" and "VIP", written for deals rather than for customers. -->
          <p class="lead">
            {m.support_solutions_internal_filing_customers_never_see_these_names()}
          </p>
          <div class="tags">
            {#each data.tags as tag (tag.id)}
              <label class="tag">
                <input type="checkbox" name="tags" value={tag.id} />
                <span>{tag.name}</span>
              </label>
            {/each}
          </div>
        </div>
      {/if}

      <div class="v2-card" style="padding:18px 20px;margin-top:14px">
        <div class="v2-label" style="margin-bottom:4px">
          {m.support_solutions_review_and_visibility()}
        </div>
        <p class="lead">
          {m.support_solutions_these_are_two_separate_facts_about_the()}
        </p>

        <div class="switches">
          <label class="f" style="max-width:220px">
            <span>{m.support_solutions_review_status()}</span>
            <select name="status" bind:value={status}>
              {#each statuses as s (s)}
                <option value={s}>{SOLUTION_STATUS_LABEL[s]}</option>
              {/each}
            </select>
            {#if !data.canRelease}
              <em>{m.support_solutions_approving_is_an_admins_call_it_is()}</em>
            {/if}
          </label>

          {#if data.canRelease}
            <div class="pub">
              <span class="pub-label">{m.support_solutions_customer_visibility()}</span>
              <div class="seg">
                <button type="button" class:on={!isPublished} onclick={() => (isPublished = false)}>
                  <EyeOff size={13} />{m.support_solutions_internal()}
                </button>
                <button type="button" class:on={isPublished} onclick={() => (isPublished = true)}>
                  <Eye size={13} />{m.support_solutions_published()}
                </button>
              </div>
              <!-- A segmented control cannot post a value on its own. The
                   checkbox is what the form actually submits. -->
              <input type="checkbox" name="is_published" checked={isPublished} hidden />
            </div>
          {/if}
        </div>

        <p class="consequence" data-tone={consequence.tone}>{consequence.text}</p>
      </div>
    </div>
  </form>
</div>

<style>
  .f {
    display: block;
  }
  .f > span {
    display: block;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--v2-slate);
    margin-bottom: 5px;
  }
  .f em {
    display: block;
    margin-top: 5px;
    font-style: normal;
    font-size: 11.5px;
    color: var(--v2-slate);
    line-height: 1.5;
  }
  input,
  select,
  textarea {
    width: 100%;
    padding: 8px 10px;
    font: inherit;
    font-size: 13.5px;
    color: var(--v2-ink);
    background: var(--v2-card);
    border: 1px solid var(--v2-line);
    border-radius: 6px;
  }
  textarea {
    resize: vertical;
    line-height: 1.6;
  }
  input:focus,
  select:focus,
  textarea:focus {
    outline: 2px solid var(--v2-ember);
    outline-offset: -1px;
  }

  /* Chips rather than a listbox: a knowledge base has a handful of tags and
     they all fit, so seeing the vocabulary beats hunting through a dropdown.
     44px tall so this is usable on a phone, which is where the v2 shell
     turns these forms into a single column. */
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }
  .tag {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-height: 44px;
    padding: 0 13px;
    border: 1px solid var(--v2-rule);
    border-radius: 999px;
    font-size: 13px;
    cursor: pointer;
  }
  .tag:has(input:checked) {
    border-color: var(--v2-ink);
    background: var(--v2-ink);
    color: var(--v2-paper);
  }
  .tag input {
    /* The chip itself is the affordance; the box would be a second one.
       Sized explicitly: these forms set `input { width: 100% }`, and an
       absolutely positioned 100%-wide checkbox pushed 272px of horizontal
       overflow onto a 390px screen. Kept focusable rather than
       `display: none` so the chips still work from a keyboard. */
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
  .tag:focus-within {
    outline: 2px solid var(--v2-ink);
    outline-offset: 2px;
  }
  .lead {
    margin: 0 0 14px;
    font-size: 12.5px;
    color: var(--v2-slate);
    line-height: 1.5;
  }
  .switches {
    display: flex;
    gap: 26px;
    flex-wrap: wrap;
    align-items: flex-start;
  }
  .pub-label {
    display: block;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--v2-slate);
    margin-bottom: 5px;
  }
  .seg {
    display: flex;
    border: 1px solid var(--v2-line);
    border-radius: 6px;
    overflow: hidden;
  }
  .seg button {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 7px 12px;
    font: inherit;
    font-size: 12.5px;
    color: var(--v2-slate);
    background: var(--v2-card);
    border: 0;
    cursor: pointer;
  }
  .seg button + button {
    border-left: 1px solid var(--v2-line);
  }
  .seg button.on {
    color: var(--v2-ink);
    background: var(--v2-hover);
    font-weight: 600;
  }

  .consequence {
    margin: 16px 0 0;
    padding-top: 13px;
    border-top: 1px solid var(--v2-line);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--v2-slate);
  }
  .consequence[data-tone='clay'] {
    color: var(--v2-clay);
  }
  .consequence[data-tone='moss'] {
    color: var(--v2-moss);
  }
</style>
