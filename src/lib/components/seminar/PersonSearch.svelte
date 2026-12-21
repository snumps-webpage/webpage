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
    class="p-input search-input"
    aria-label={label}
    {placeholder}
    bind:value={query}
    oninput={() => search(query)}
  />
  {#if status === "failed"}
    <p class="p-hint search-note" role="status">
      검색하지 못했습니다. 잠시 후 다시 시도해 주세요.
    </p>
  {:else if query.trim() && status === "idle" && shown.length === 0}
    <p class="p-hint search-note" role="status">검색 결과가 없습니다.</p>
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

  .search-results {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    z-index: 20;
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--rule-control);
    border-top: 0;
    background: var(--paper);
  }

  .result-item {
    display: flex;
    align-items: baseline;
    gap: 8px;
    width: 100%;
    min-height: var(--touch);
    padding: 8px 12px;
    border: 0;
    border-bottom: 1px solid var(--rule-row);
    background: transparent;
    color: var(--ink);
    font-family: var(--font-sans);
    text-align: left;
    cursor: pointer;
  }

  li:last-child .result-item {
    border-bottom: 0;
  }

  .result-item:hover,
  .result-item:focus-visible {
    background: var(--accent-wash);
    color: var(--accent);
  }

  .r-name {
    font-weight: 600;
  }

  .r-detail {
    font-size: var(--text-xs);
    color: var(--ink-3);
  }
</style>
