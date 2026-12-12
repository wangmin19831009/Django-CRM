<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { CATEGORY_LABEL } from '../labels.js';
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  let submitting = $state(false);
</script>

<PageHeader title={m.support_help_new_support_ticket()} center width="720px">
  {#snippet sub()}{m.support_help_tell_us_what_happened_and_what_you()}{/snippet}
</PageHeader>

<div class="v2-scroll">
  <div
    class="v2-pad"
    style="padding-top:18px;padding-bottom:32px;max-width:720px;margin-inline:auto"
  >
    {#if form?.error}
      <p class="v2-card error">{form.error}</p>
    {/if}

    <form
      method="POST"
      enctype="multipart/form-data"
      class="v2-card form"
      use:enhance={() => {
        submitting = true;
        return async ({ update }) => {
          await update();
          submitting = false;
        };
      }}
    >
      <div class="v2-field">
        <label for="subject">{m.support_help_subject()}</label>
        <input
          id="subject"
          class="v2-input"
          name="subject"
          maxlength="200"
          required
          value={form?.subject ?? ''}
          placeholder={m.support_help_a_short_summary_of_the_problem()}
        />
      </div>

      <div class="v2-field">
        <label for="category">{m.support_help_category()}</label>
        <select id="category" class="v2-input" name="category" required>
          <option value="">{m.support_help_choose_a_category()}</option>
          {#each data.categories as category (category.value)}
            <option value={category.value} selected={form?.category === category.value}
              >{CATEGORY_LABEL[category.value] ?? category.label}</option
            >
          {/each}
        </select>
      </div>

      <div class="v2-field">
        <label for="body">{m.support_help_what_do_you_need_help_with()}</label>
        <textarea
          id="body"
          class="v2-input"
          name="body"
          rows="8"
          maxlength="10000"
          required
          placeholder={m.support_help_include_what_you_tried_what_you_expected()}
          >{form?.body ?? ''}</textarea
        >
      </div>

      <div class="v2-field">
        <label for="attachment">{m.support_help_attachment_optional()}</label>
        <input id="attachment" class="v2-input" type="file" name="attachment" />
        <span class="v2-sub" style="font-size:11.5px"
          >{m.support_help_up_to_25_mb_remove_secrets_and()}</span
        >
      </div>

      <div class="actions">
        <button class="v2-btn v2-btn-primary" type="submit" disabled={submitting}
          >{submitting ? m.support_help_opening() : m.support_help_open_ticket()}</button
        >
        <a class="v2-btn" href={resolve('help')}>{m.common_cancel()}</a>
      </div>
    </form>
  </div>
</div>

<style>
  .form {
    padding: 18px;
    display: grid;
    gap: 18px;
  }
  .error {
    padding: 10px 13px;
    margin-bottom: 16px;
    color: var(--v2-rust);
    font-size: 13px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
