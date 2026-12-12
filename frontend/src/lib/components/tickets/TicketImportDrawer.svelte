<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { CASE_STATUS_LABEL, CASE_PRIORITY_LABEL } from '#lib/v2/enums.js';
  import { refreshAll } from '$app/navigation';
  import { deserialize } from '$app/forms';
  import { Loader2, Upload, FileText, Download, CheckCircle2, AlertCircle } from '@lucide/svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Dialog from '#lib/components/ui/dialog/index.js';
  import { downloadImportErrors } from '#lib/utils/csv.js';
  import type { components } from '#lib/api-schema.js';

  /**
   * Two-step CSV import flow: upload → preview → confirm.
   * The drawer is purely presentational; the network calls go to the
   * SvelteKit form actions defined in tickets/+page.server.ts, which
   * forward the multipart upload to Django.
   */
  let {
    open = $bindable(false),
    onOpenChange
  }: { open: boolean; onOpenChange?: (v: boolean) => void } = $props();

  let step: 'select' | 'preview' | 'done' = $state('select');
  let file: File | null = $state(null);
  let dragOver = $state(false);
  let busy = $state(false);

  type Schemas = components['schemas'];
  /** What the import actions answer (`forwardCsvImport`), deserialized. */
  type ImportAnswer = {
    type: 'success' | 'failure' | 'redirect' | 'error';
    data?: {
      importPreview?: Schemas['CaseImportPreviewResponse'];
      importCommit?: Schemas['CaseImportCommitResponse'];
      importError?: string;
      importErrors?: Schemas['CaseImportRowError'][];
    };
  };

  let preview: Schemas['CaseImportPreviewResponse'] | null = $state(null);
  let formError: string | null = $state(null);
  /**
   * Per-row errors returned by the commit endpoint when the uploaded file
   * changed between preview and commit. Rendered in the same shape as preview
   * errors so users can act on them without re-running preview.
   */
  let commitErrors: { row: number; field: string; message: string }[] = $state([]);

  let commitResult: { created: number; ids: string[] } | null = $state(null);

  const TEMPLATE_HEADERS = [
    'name',
    'status',
    'priority',
    'description',
    'case_type',
    'account_name',
    'contact_emails',
    'assigned_emails',
    'team_names',
    'tags',
    'closed_on'
  ];
  const TEMPLATE_EXAMPLE = [
    'Login button broken',
    'New',
    'High',
    'Returns 500 on submit',
    'Incident',
    'Acme Corp',
    'pat@acme.test',
    'agent@yourco.com',
    'Support',
    'auth;urgent',
    ''
  ];

  function reset() {
    step = 'select';
    file = null;
    preview = null;
    commitResult = null;
    commitErrors = [];
    formError = null;
    busy = false;
  }

  $effect(() => {
    if (!open) reset();
  });

  function downloadTemplate() {
    const csv = [
      TEMPLATE_HEADERS.join(','),
      TEMPLATE_EXAMPLE.map((v) => (v.includes(',') ? `"${v}"` : v)).join(',')
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tickets-import-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function onFileChange(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0];
    if (f) file = f;
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    const f = e.dataTransfer?.files?.[0];
    if (f) file = f;
  }

  /**
   * The Node adapter refuses a body over BODY_SIZE_LIMIT (512K unless the
   * deploy sets it; the image sets 6M) with a plain-text 413 before the
   * action runs, which `deserialize` cannot parse.
   */
  async function readResult(res: Response): Promise<ImportAnswer> {
    if (res.status === 413) {
      return {
        type: 'failure',
        data: {
          importError: m.import_file_too_large()
        }
      };
    }
    return deserialize(await res.text()) as ImportAnswer;
  }

  async function submitPreview() {
    if (!file) return;
    formError = null;
    commitErrors = [];
    busy = true;
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('?/importPreview', { method: 'POST', body: fd });
      const result = await readResult(res);
      if (result.type === 'failure') {
        formError = String(result.data?.importError || m.import_preview_failed());
        return;
      }
      if (result.type === 'success' && result.data?.importPreview) {
        preview = result.data.importPreview;
        if (preview?.header_error) {
          formError = preview.header_error;
          return;
        }
        step = 'preview';
      } else {
        formError = m.import_unexpected_response_from_server();
      }
    } catch (err) {
      formError = err instanceof Error ? err.message : m.import_preview_failed();
    } finally {
      busy = false;
    }
  }

  async function submitCommit() {
    if (!file || !preview || preview.errors.length > 0) return;
    commitErrors = [];
    busy = true;
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('?/importCommit', { method: 'POST', body: fd });
      const result = await readResult(res);
      if (result.type === 'failure') {
        formError = String(result.data?.importError || m.import_import_failed());
        const errs = result.data?.importErrors;
        if (Array.isArray(errs) && errs.length) {
          commitErrors = errs;
        }
        return;
      }
      if (result.type === 'success' && result.data?.importCommit) {
        commitResult = result.data.importCommit;
        step = 'done';
        await refreshAll();
      }
    } catch (err) {
      formError = err instanceof Error ? err.message : m.import_import_failed();
    } finally {
      busy = false;
    }
  }
</script>

<Dialog.Root bind:open onOpenChange={(v) => onOpenChange?.(v)}>
  <Dialog.Content class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
    <Dialog.Header>
      <Dialog.Title class="flex items-center gap-2">
        <Upload class="h-4 w-4" />
        {m.import_import_tickets_from_csv()}
      </Dialog.Title>
      <Dialog.Description>
        {m.import_tickets_csv_description()}
      </Dialog.Description>
    </Dialog.Header>

    {#if step === 'select'}
      <div class="space-y-4">
        <button
          type="button"
          class="block w-full rounded-lg border-2 border-dashed border-[var(--border-default)] bg-[var(--surface-muted)] p-6 text-left transition-colors hover:bg-[var(--surface-default)] {dragOver
            ? 'border-[var(--color-primary-default)] bg-[var(--surface-default)]'
            : ''}"
          ondragover={(e) => {
            e.preventDefault();
            dragOver = true;
          }}
          ondragleave={() => (dragOver = false)}
          ondrop={onDrop}
          onclick={() => document.getElementById('ticket-import-file')?.click()}
        >
          <div class="flex items-center gap-3">
            <FileText class="h-8 w-8 shrink-0 text-[var(--text-secondary)]" />
            <div class="min-w-0">
              {#if file}
                <p class="truncate text-sm font-medium">{file.name}</p>
                <p class="text-xs text-[var(--text-secondary)]">
                  {m.import_replace_csv_hint({ size: (file.size / 1024).toFixed(1) })}
                </p>
              {:else}
                <p class="text-sm font-medium">
                  {m.import_drop_a_csv_file_here_or_click_to_choose()}
                </p>
                <p class="text-xs text-[var(--text-secondary)]">{m.import_csv_only_up_to_5_mb()}</p>
              {/if}
            </div>
          </div>
        </button>
        <input
          id="ticket-import-file"
          type="file"
          accept=".csv"
          class="hidden"
          onchange={onFileChange}
        />

        <div
          class="rounded-lg border border-[var(--border-default)] bg-[var(--surface-muted)] p-3 text-xs"
        >
          <p class="font-medium">{m.import_csv_format()}</p>
          <p class="mt-1 text-[var(--text-secondary)]">
            {#each messageParts(({ name, status, priority }) => m.import_ticket_csv_headers( { name, status, priority, headers: 'description, case_type, account_name, contact_emails, assigned_emails, team_names, tags', dateField: 'closed_on', dateFormat: 'YYYY-MM-DD' } ), 'name', 'status', 'priority') as part, position (position)}
              {#if typeof part === 'string'}{part}
              {:else if part.slot === 'name'}<code class="rounded bg-[var(--surface-default)] px-1"
                  >{TEMPLATE_HEADERS[0]}</code
                >
              {:else if part.slot === 'status'}<code
                  class="rounded bg-[var(--surface-default)] px-1">{TEMPLATE_HEADERS[1]}</code
                >
              {:else}<code class="rounded bg-[var(--surface-default)] px-1"
                  >{TEMPLATE_HEADERS[2]}</code
                >
              {/if}
            {/each}
          </p>
          <button
            type="button"
            class="mt-2 inline-flex items-center gap-1 text-[var(--color-primary-default)] hover:underline max-md:min-h-11"
            onclick={downloadTemplate}
          >
            <Download class="h-3.5 w-3.5" />{m.import_download_csv_template()}
          </button>
        </div>

        {#if formError}
          <div
            class="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800"
          >
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        {/if}
      </div>

      <Dialog.Footer>
        <Button class="max-md:h-11" type="button" variant="outline" onclick={() => (open = false)}
          >{m.common_cancel()}</Button
        >
        <Button class="max-md:h-11" type="button" disabled={!file || busy} onclick={submitPreview}>
          {#if busy}<Loader2 class="mr-1 h-3.5 w-3.5 animate-spin" />{/if}
          {m.import_preview()}
        </Button>
      </Dialog.Footer>
    {:else if step === 'preview' && preview}
      {@const hasErrors = preview.errors.length > 0}
      <div class="space-y-4">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1 rounded-full bg-[var(--surface-muted)] px-3 py-1 text-xs font-medium"
          >
            {m.import_preview_total({ count: preview.summary.total })}
          </span>
          <span
            class="inline-flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-xs font-medium text-green-800"
          >
            <CheckCircle2 class="h-3.5 w-3.5" />{m.import_preview_valid({
              count: preview.summary.valid
            })}
          </span>
          {#if preview.summary.invalid > 0}
            <span
              class="inline-flex items-center gap-1 rounded-full bg-red-50 px-3 py-1 text-xs font-medium text-red-800"
            >
              <AlertCircle class="h-3.5 w-3.5" />{m.import_preview_invalid({
                count: preview.summary.invalid
              })}
            </span>
          {/if}
        </div>

        {#if preview.valid.length > 0}
          <div class="max-h-48 overflow-auto rounded-md border border-[var(--border-default)]">
            <table class="w-full text-xs">
              <thead class="sticky top-0 bg-[var(--surface-muted)]">
                <tr>
                  <th class="px-2 py-1 text-left font-medium">#</th>
                  <th class="px-2 py-1 text-left font-medium">{m.common_name()}</th>
                  <th class="px-2 py-1 text-left font-medium">{m.common_status()}</th>
                  <th class="px-2 py-1 text-left font-medium">{m.common_priority()}</th>
                  <th class="px-2 py-1 text-left font-medium">{m.common_account()}</th>
                </tr>
              </thead>
              <tbody>
                {#each preview.valid.slice(0, 20) as row (row.row)}
                  <tr class="border-t border-[var(--border-default)]">
                    <td class="px-2 py-1 text-[var(--text-secondary)]">{row.row}</td>
                    <td class="max-w-[200px] truncate px-2 py-1">{row.name}</td>
                    <td class="px-2 py-1">{CASE_STATUS_LABEL[row.status] ?? row.status}</td>
                    <td class="px-2 py-1">{CASE_PRIORITY_LABEL[row.priority] ?? row.priority}</td>
                    <td class="max-w-[140px] truncate px-2 py-1 text-[var(--text-secondary)]">
                      {row.account_id ? '✓' : '—'}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
            {#if preview.valid.length > 20}
              <div
                class="border-t border-[var(--border-default)] bg-[var(--surface-muted)] px-2 py-1 text-center text-[10px] text-[var(--text-secondary)]"
              >
                {m.import_preview_shown({ shown: 20, count: preview.valid.length })}
              </div>
            {/if}
          </div>
        {/if}

        {#if hasErrors}
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <p class="text-sm font-medium text-red-800">
                {m.import_preview_errors({ count: preview.errors.length })}
              </p>
              <button
                type="button"
                class="inline-flex items-center gap-1 text-xs text-[var(--color-primary-default)] hover:underline max-md:min-h-11"
                onclick={() => downloadImportErrors(preview?.errors ?? [], 'tickets')}
              >
                <Download class="h-3 w-3" />{m.import_download_errors()}
              </button>
            </div>
            <div class="max-h-40 overflow-auto rounded-md border border-red-200 bg-red-50">
              <table class="w-full text-xs">
                <thead class="sticky top-0 bg-red-100">
                  <tr>
                    <th class="px-2 py-1 text-left font-medium">{m.import_row()}</th>
                    <th class="px-2 py-1 text-left font-medium">{m.import_field()}</th>
                    <th class="px-2 py-1 text-left font-medium">{m.enum_case_type_problem()}</th>
                  </tr>
                </thead>
                <tbody>
                  {#each preview.errors as err (`${err.row}-${err.field}-${err.message}`)}
                    <tr class="border-t border-red-200">
                      <td class="px-2 py-1 font-mono">{err.row}</td>
                      <td class="px-2 py-1">{err.field}</td>
                      <td class="px-2 py-1">{err.message}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </div>
        {/if}

        {#if commitErrors.length > 0}
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <p class="text-sm font-medium text-red-800">
                {m.import_commit_errors({ count: commitErrors.length })}
              </p>
              <button
                type="button"
                class="inline-flex items-center gap-1 text-xs text-[var(--color-primary-default)] hover:underline max-md:min-h-11"
                onclick={() => downloadImportErrors(commitErrors, 'tickets')}
              >
                <Download class="h-3 w-3" />{m.import_download_errors()}
              </button>
            </div>
            <div class="max-h-40 overflow-auto rounded-md border border-red-200 bg-red-50">
              <table class="w-full text-xs">
                <thead class="sticky top-0 bg-red-100">
                  <tr>
                    <th class="px-2 py-1 text-left font-medium">{m.import_row()}</th>
                    <th class="px-2 py-1 text-left font-medium">{m.import_field()}</th>
                    <th class="px-2 py-1 text-left font-medium">{m.enum_case_type_problem()}</th>
                  </tr>
                </thead>
                <tbody>
                  {#each commitErrors as err (`${err.row}-${err.field}-${err.message}`)}
                    <tr class="border-t border-red-200">
                      <td class="px-2 py-1 font-mono">{err.row}</td>
                      <td class="px-2 py-1">{err.field}</td>
                      <td class="px-2 py-1">{err.message}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </div>
        {/if}

        {#if formError}
          <div
            class="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800"
          >
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        {/if}
      </div>

      <Dialog.Footer>
        <Button class="max-md:h-11" type="button" variant="outline" onclick={() => reset()}
          >{m.common_back()}</Button
        >
        <Button
          class="max-md:h-11"
          type="button"
          disabled={hasErrors || preview.summary.valid === 0 || busy}
          onclick={submitCommit}
        >
          {#if busy}<Loader2 class="mr-1 h-3.5 w-3.5 animate-spin" />{/if}
          {m.import_commit_tickets({ count: preview.summary.valid })}
        </Button>
      </Dialog.Footer>
    {:else if step === 'done' && commitResult}
      <div class="space-y-4 py-2">
        <div class="flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 p-4">
          <CheckCircle2 class="h-6 w-6 text-green-700" />
          <div>
            <p class="text-sm font-medium text-green-900">
              {m.import_tickets_imported({ count: commitResult.created })}
            </p>
            <p class="text-xs text-green-800">{m.import_the_tickets_list_has_been_refreshed()}</p>
          </div>
        </div>
      </div>
      <Dialog.Footer>
        <Button class="max-md:h-11" type="button" onclick={() => (open = false)}
          >{m.work_projects_close()}</Button
        >
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
