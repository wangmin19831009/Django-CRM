<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { tick } from 'svelte';
  import { Plus, X } from '@lucide/svelte';
  import {
    fieldOf,
    operatorsFor,
    operatorLabel,
    valueKind,
    withStored,
    blankCondition,
    keptValue,
    type Catalogue,
    type CatalogueObject,
    type Field,
    type RuleCondition,
    type RuleValue
  } from '#lib/v2/automation.js';
  import RuleValueInput from './RuleValueInput.svelte';

  /**
   * ONLY IF: whether all or any of the conditions must hold, and the rows.
   * `errors.rows[i]` is the server's message for the row now shown at `i`.
   */
  let {
    catalogue,
    object,
    event,
    match = $bindable(),
    conditions = $bindable(),
    errors = {}
  }: {
    catalogue: Catalogue;
    object: CatalogueObject | null;
    event: string;
    match: string;
    conditions: RuleCondition[];
    errors?: { match?: string | null; list?: string | null; rows?: (string | null)[] };
  } = $props();

  let addButton: HTMLButtonElement | undefined = $state();

  let limit = $derived(catalogue?.limits?.conditions ?? Infinity);
  let fields = $derived((object?.fields ?? []).map((f) => ({ value: f.key, label: f.label })));

  /** The operators offered, plus a stored one they no longer include. */
  function operators(cond: RuleCondition, field: Field | null) {
    const offered = operatorsFor(catalogue, field, event).map((op) => ({
      value: op,
      label: operatorLabel(op, field?.type)
    }));
    if (!cond.op || offered.some((o) => o.value === cond.op)) return offered;
    // With the field gone, the field is what is marked; the test reads as it was.
    const label = field
      ? m.automation_unavailable({ value: operatorLabel(cond.op, field.type) })
      : operatorLabel(cond.op);
    return [...offered, { value: cond.op, label }];
  }

  function chooseField(cond: RuleCondition, key: string) {
    cond.field = key;
    cond.op = operatorsFor(catalogue, fieldOf(object, key), event)[0] ?? '';
    cond.value = null;
  }

  function chooseOp(cond: RuleCondition, op: string) {
    cond.value = keptValue(fieldOf(object, cond.field), cond.op, op, cond.value);
    cond.op = op;
  }

  async function add() {
    conditions = [...conditions, blankCondition()];
    await tick();
    document.getElementById(`cond-${conditions.length - 1}-field`)?.focus();
  }

  async function remove(at: number) {
    conditions = conditions.filter((_, i) => i !== at);
    await tick();
    addButton?.focus();
  }

  /** A stored value whose field is gone, as text. */
  const asText = (value: RuleValue) => (Array.isArray(value) ? value.join(', ') : String(value));
</script>

{#if conditions.length}
  <select
    class="v2-input cr-match"
    aria-label={m.automation_how_the_conditions_combine()}
    bind:value={match}
    aria-invalid={errors.match ? 'true' : undefined}
  >
    <option value="all">{m.automation_all_of_these_hold()}</option>
    <option value="any">{m.automation_any_of_these_hold()}</option>
  </select>
  {#if errors.match}<p class="v2-error">{errors.match}</p>{/if}
{:else}
  <p class="v2-hint cr-none">{m.automation_no_conditions()}</p>
{/if}

{#each conditions as cond, i (cond)}
  {@const field = fieldOf(object, cond.field)}
  {@const error = errors.rows?.[i] ?? null}
  <div class="cr-item">
    <div class="cr-row">
      <select
        id="cond-{i}-field"
        class="v2-input cr-field"
        aria-label={m.automation_condition_index_field({ index: i + 1 })}
        value={cond.field}
        onchange={(e) => chooseField(cond, e.currentTarget.value)}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `cond-${i}-error` : undefined}
      >
        {#if !cond.field}<option value="">{m.common_choose_a_field()}</option>{/if}
        {#each withStored(fields, cond.field) as o (o.value)}
          <option value={o.value}>{o.label}</option>
        {/each}
      </select>
      {#if cond.field}
        <select
          class="v2-input cr-op"
          aria-label={m.automation_condition_index_test({ index: i + 1 })}
          value={cond.op}
          onchange={(e) => chooseOp(cond, e.currentTarget.value)}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? `cond-${i}-error` : undefined}
        >
          {#if !cond.op}<option value="">{m.automation_choose_a_test()}</option>{/if}
          {#each operators(cond, field) as o (o.value)}
            <option value={o.value}>{o.label}</option>
          {/each}
        </select>
      {/if}
      <div class="cr-value">
        {#if field && cond.op}
          <RuleValueInput
            {field}
            kind={valueKind(field, cond.op)}
            bind:value={cond.value}
            people={catalogue?.people ?? []}
            id="cond-{i}-value"
            label={m.automation_condition_index_value({ index: i + 1 })}
            invalid={Boolean(error)}
            describedby={error ? `cond-${i}-error` : undefined}
          />
        {:else if cond.value !== null && cond.value !== undefined}
          <span class="v2-muted cr-stored">{asText(cond.value)}</span>
        {/if}
      </div>
      <button
        type="button"
        class="v2-btn cr-remove"
        aria-label={m.automation_remove_condition_index({ index: i + 1 })}
        onclick={() => remove(i)}
      >
        <X />
      </button>
    </div>
    {#if cond.field && !field}
      <p class="v2-muted cr-lost">{m.automation_field_unavailable()}</p>
    {/if}
    {#if error}<p class="v2-error" id="cond-{i}-error">{error}</p>{/if}
  </div>
{/each}

<div class="cr-foot">
  <button
    bind:this={addButton}
    type="button"
    class="v2-btn cr-add"
    onclick={add}
    disabled={conditions.length >= limit}
  >
    <Plus />{m.automation_add_condition()}
  </button>
  {#if conditions.length >= limit}
    <p class="v2-hint">{m.automation_conditions_limit({ limit })}</p>
  {/if}
  {#if errors.list}<p class="v2-error">{errors.list}</p>{/if}
</div>

<style>
  .cr-match {
    width: auto;
    margin-top: 8px;
  }
  .cr-none {
    margin-top: 8px;
  }
  .cr-item {
    padding: 10px 0;
  }
  .cr-item + .cr-item {
    border-top: 1px dashed var(--v2-line);
  }
  .cr-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 0.9fr) minmax(0, 1.3fr) 44px;
    grid-template-areas: 'field op value remove';
    gap: 8px;
    align-items: start;
  }
  .cr-field {
    grid-area: field;
  }
  .cr-op {
    grid-area: op;
  }
  .cr-value {
    grid-area: value;
    min-width: 0;
  }
  .cr-remove {
    grid-area: remove;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    justify-content: center;
  }
  .cr-stored {
    display: block;
    padding-top: 10px;
    overflow-wrap: anywhere;
  }
  .cr-lost {
    margin: 6px 0 0;
  }
  .cr-foot {
    margin-top: 6px;
  }
  .cr-add {
    min-height: 44px;
  }
  @media (max-width: 768px) {
    .cr-row {
      grid-template-columns: minmax(0, 1fr) 44px;
      grid-template-areas:
        'field remove'
        'op op'
        'value value';
    }
    .cr-row :global(.v2-input),
    .cr-match {
      min-height: 44px;
    }
  }
</style>
