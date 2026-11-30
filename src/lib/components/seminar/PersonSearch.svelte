<script lang="ts">
  export interface PersonHit {
    id: string;
    name: string;
    detail: string;
  }

  let {
    kind,
    label,
    placeholder,
    exclude = [],
    onpick,
  }: {
    kind: "member" | "speaker";
    label: string;
    placeholder: string;
    exclude?: readonly string[];
    onpick: (hit: PersonHit) => void;
  } = $props();

  const DEBOUNCE_MS = 250;

  let query = $state("");
  let hits = $state<PersonHit[]>([]);
  let status = $state<"idle" | "loading" | "failed">("idle");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: AbortController | undefined;

  const shown = $derived(hits.filter((h) => !exclude.includes(h.id)));

  /** 입력이 멈춘 뒤 한 번만 묻고, 늦게 도착한 이전 응답은 버린다. */
  function search(value: string) {
    clearTimeout(timer);
    inflight?.abort();
    const q = value.trim();
    if (q === "") {
      hits = [];
      status = "idle";
      return;
    }
    timer = setTimeout(async () => {
      const controller = new AbortController();
      inflight = controller;
      status = "loading";
      try {
        const res = await fetch(
          `/api/people/search?kind=${kind}&q=${encodeURIComponent(q)}`,
          { signal: controller.signal },
        );
        if (!res.ok) throw new Error(String(res.status));
        hits = ((await res.json()) as { items: PersonHit[] }).items;
        status = "idle";
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("[person-search]", error);
        hits = [];
        status = "failed";
      }
    }, DEBOUNCE_MS);
  }

  function pick(hit: PersonHit) {
    onpick(hit);
    query = "";
    hits = [];
  }
</script>

<div class="person-search">
  <input
    type="search"
    class="search-input"
    aria-label={label}
    {placeholder}
    bind:value={query}
    oninput={() => search(query)}
  />
  {#if status === "failed"}
    <p class="search-note" role="status">
      검색하지 못했습니다. 잠시 후 다시 시도해 주세요.
    </p>
  {:else if query.trim() && status === "idle" && shown.length === 0}
    <p class="search-note" role="status">검색 결과가 없습니다.</p>
  {/if}
  {#if shown.length > 0}
    <ul class="search-results">
      {#each shown as hit (hit.id)}
        <li>
          <button type="button" class="result-item" onclick={() => pick(hit)}>
            <span class="r-name">{hit.name}</span>
            {#if hit.detail}<span class="r-detail">{hit.detail}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .person-search {
    position: relative;
  }

  .search-input {
    width: 100%;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
    color: var(--latex-text);
    font-family: var(--font-body);
  }

  .search-note {
    margin: 0.3rem 0 0;
    color: var(--latex-muted);
    font-size: 0.78rem;
  }

  .search-results {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    z-index: 20;
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--latex-rule);
    background: var(--latex-bg);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  }

  .result-item {
    width: 100%;
    display: flex;
    gap: 0.45rem;
    align-items: baseline;
    padding: 0.65rem 0.8rem;
    border: 0;
    border-bottom: 1px solid var(--latex-rule);
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .result-item:hover,
  .result-item:focus-visible {
    background: var(--latex-text);
    color: var(--latex-bg);
  }

  .r-name {
    font-family: var(--font-display);
    font-weight: 540;
  }

  .r-detail {
    font-size: 0.7rem;
    opacity: 0.8;
  }
</style>
