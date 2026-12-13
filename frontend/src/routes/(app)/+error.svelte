<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { isOrgAccessCode } from '#lib/v2/org-access.js';
  import OrgAccessBlocked from '#lib/components/OrgAccessBlocked.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import { isOrgAdmin } from '#lib/admin.js';
  import { labelOf } from '#lib/v2/modules.js';
  import { asInternalPath } from '#lib/utils/paths.js';
  import { FileQuestion, Lock, ToggleLeft, TriangleAlert } from '@lucide/svelte';

  /**
   * Every failed load in /v2 lands here. Four cases, four different things
   * to do next, which is the point: "Something went wrong" tells you nothing
   * and leaves you on a dead page.
   *
   * 403 deliberately does not say whether the record exists. Confirming that
   * an id is real to somebody who cannot open it is an information leak, so
   * the copy talks about access, never about the record.
   */
  let status = $derived(page.status);
  let blocked = $derived(status === 403 && isOrgAccessCode(page.error?.code));
  let localizedMessage = $derived(page.error?.localizedMessage);
  let moduleOff = $derived(page.error?.code === 'module_off');
  // The API's refusal names the module but not its label, which follows terminology.
  let moduleLabel = $derived(
    page.error?.label || (page.error?.module ? labelOf(page.data.modules, page.error.module) : '')
  );

  let shape = $derived(
    moduleOff
      ? {
          icon: ToggleLeft,
          title: moduleLabel ? m.error_module_off({ module: moduleLabel }) : m.error_switched_off(),
          body: page.error?.message ?? ''
        }
      : status === 404
        ? {
            icon: FileQuestion,
            title: m.error_missing_record(),
            body: localizedMessage || m.error_missing_record_description()
          }
        : status === 403
          ? {
              icon: Lock,
              title: m.error_access_denied(),
              body: localizedMessage || m.error_contact_admin()
            }
          : {
              icon: TriangleAlert,
              title: m.error_load_failed(),
              body:
                localizedMessage ||
                (status >= 500 ? m.error_server_description() : m.error_check_url())
            }
  );
</script>

{#if blocked}
  <OrgAccessBlocked hasOtherOrgs={page.error?.hasOtherOrgs} />
{:else}
  <div class="v2-scroll">
    <EmptyState title={shape.title} body={shape.body}>
      {#snippet icon()}
        <shape.icon size={21} />
      {/snippet}
      {#snippet actions()}
        {#if status >= 500 && !moduleOff}
          <button class="v2-btn v2-btn-primary" onclick={() => location.reload()}
            >{m.common_try_again()}</button
          >
        {/if}
        <a class="v2-btn" href={resolve('')}>{m.error_back_to_today()}</a>
        {#if moduleOff && isOrgAdmin(page.data)}
          <a class="v2-btn" href={resolve(asInternalPath('/settings/apps'))}
            >{m.error_open_settings_apps()}</a
          >
        {/if}
      {/snippet}
    </EmptyState>

    <p class="v2-sub" style="text-align:center;font-size:11.5px">
      <span class="v2-num">{status}</span>
      · {page.url.pathname}
    </p>
  </div>
{/if}
