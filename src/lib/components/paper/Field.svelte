<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Label + control + hint + error. The control is a snippet that receives
   * the ids to wire: `{id, describedBy, invalid}` — put them on the input:
   *
   *   <Field label="이름" error={issues.name}>
   *     {#snippet control(a)}<input class="p-input" id={a.id}
   *       aria-describedby={a.describedBy} aria-invalid={a.invalid} />{/snippet}
   *   </Field>
   */
  const uid = $props.id();
  let {
    label,
    id = `f-${uid}`,
    hint = "",
    error = "",
    required = false,
    class: klass = "",
    control,
  }: {
    label: string;
    id?: string;
    hint?: string;
    error?: string | null;
    required?: boolean;
    class?: string;
    control: Snippet<
      [{ id: string; describedBy: string | undefined; invalid: boolean }]
    >;
  } = $props();

  const describedBy = $derived(
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") ||
      undefined,
  );
</script>

<div class="p-field {klass}">
  <label class="p-label" for={id}
    >{label}{#if required}<span class="p-field__req" aria-hidden="true">
        *</span
      >{/if}</label
  >
  {@render control({ id, describedBy, invalid: !!error })}
  {#if hint}<p class="p-field__hint" id="{id}-hint">{hint}</p>{/if}
  {#if error}<p class="p-field__error" id="{id}-error">{error}</p>{/if}
</div>

<style>
  .p-field {
    min-width: 0;
  }
  .p-field__req {
    color: var(--danger-ink);
  }
  .p-field__hint,
  .p-field__error {
    margin: 6px 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.6;
  }
  .p-field__hint {
    color: var(--ink-3);
  }
  .p-field__error {
    color: var(--danger-ink);
  }
</style>
