import { createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "../../Icon";
import style from "../../../styles/components/(home)/explore/ExploreHeader.module.css";

interface ExploreHeaderProps {
  tags: string[];
}

export default function ExploreHeader(props: ExploreHeaderProps): JSX.Element {
  const [query, setQuery] = createSignal<string>("");
  const [filterOpen, setFilterOpen] = createSignal<boolean>(false);
  const [activeTags, setActiveTags] = createSignal<Set<string>>(new Set());

  const toggleFilter = (): void => {
    setFilterOpen(!filterOpen());
  };

  const toggleTag = (tag: string): void => {
    setActiveTags((previous: Set<string>): Set<string> => {
      const next: Set<string> = new Set(previous);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return next;
    });
  };

  return (
    <div id={style.exploreHeader}>
      <div id={style.searchRow}>
        <form id={style.searchForm} role="search">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4.2-4.2" />
          </svg>
          <input
            type="search"
            placeholder="Search"
            aria-label="Search"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </form>
        <button
          type="button"
          aria-label="Search filters"
          aria-expanded={filterOpen() ? "true" : "false"}
          class={filterOpen() ? style.filterActive : undefined}
          onClick={toggleFilter}
        >
          <span id={style.filterIcon}><Icon name="sliders" /></span>
        </button>
      </div>
      <Show when={filterOpen()}>
        <div id={style.tagRow}>
          <For each={props.tags}>
            {(tag) => (
              <button
                type="button"
                class={activeTags().has(tag) ? style.activeTag : undefined}
                onClick={() => toggleTag(tag)}
              >
                {tag}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
