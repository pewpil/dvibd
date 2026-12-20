import type { JSX } from "@solidjs/web";
import {
  createMemo,
  createSignal,
  createStore,
  For,
  Match,
  Show,
  Switch,
} from "solid-js";
import {
  filterDiagrams,
  groupDiagrams,
  MERMAID_CATEGORIES,
  MERMAID_VERSION,
  type DiagramEntry,
  type DiagramSource,
  type SourceGroup,
} from "../data/diagrams";
import BrandLockup from "./BrandLockup";
import CategoryHeader from "./CategoryHeader";
import CreateButton from "./CreateButton";
import DiagramRow from "./DiagramRow";
import IconButton from "./IconButton";
import SearchField from "./SearchField";
import SourceHeading from "./SourceHeading";
import StatePanel from "./StatePanel";
import ThemeToggle from "./ThemeToggle";
import style from "../styles/components/LibraryPanel.module.css";

export type LibraryPanelVariant = "sidebar" | "drawer";

export interface LibraryDisclosureDefaults {
  readonly source: DiagramSource;
  readonly category: string | null;
}

export interface LibraryPanelProps {
  diagrams: readonly DiagramEntry[];
  defaults: LibraryDisclosureDefaults;
  /** Namespaces the DOM ids shared by the two rendered panels. */
  idPrefix: string;
  variant: LibraryPanelVariant;
  /** Marks the row of the diagram currently open in the reader. */
  selectedSlug?: string;
  /** Called after a linked row activates, e.g. to close the drawer. */
  onDiagramNavigate?: () => void;
  onClose?: () => void;
}

interface DisclosureState {
  sources: Partial<Record<DiagramSource, boolean>>;
  categories: Partial<Record<DiagramSource, string | null>>;
}

const PLANNED_NOTE: string = "Diagram creation is planned.";

/**
 * The library surface shared by the desktop sidebar and the mobile drawer.
 * Each rendered instance owns its own search and disclosure state, seeded by
 * `defaults`, so the two responsive surfaces never fight over one state.
 */
export default function LibraryPanel(props: LibraryPanelProps): JSX.Element {
  const [query, setQuery] = createSignal<string>("");
  const [disclosure, setDisclosure] = createStore<DisclosureState>({
    sources: {},
    categories: {},
  });
  let searchInput: HTMLInputElement | undefined;

  const normalizedQuery = createMemo<string>(() =>
    query().trim().toLowerCase(),
  );

  const filtered = createMemo<readonly DiagramEntry[]>(() =>
    filterDiagrams(props.diagrams, normalizedQuery()),
  );

  const groups = createMemo<readonly SourceGroup[]>(() =>
    groupDiagrams(filtered()),
  );

  const noMatches = createMemo<boolean>(
    () => normalizedQuery().length > 0 && filtered().length === 0,
  );

  const isStateMode = createMemo<boolean>(
    () => props.diagrams.length === 0 || noMatches(),
  );

  const createNoteId = (): string => `${props.idPrefix}-create-note`;

  /** The reader route exists for Mermaid flowcharts only in this pass. */
  const diagramHref = (diagram: DiagramEntry): string | undefined =>
    diagram.source === "mermaid" && diagram.type === "flowchart"
      ? `/d/${diagram.slug}`
      : undefined;

  const sourceRegionId = (source: DiagramSource): string =>
    `${props.idPrefix}-source-${source}`;

  const categoryRegionId = (category: string): string =>
    `${props.idPrefix}-category-${category
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")}`;

  /** The entry whose row is selected, when the route passes a known slug. */
  const selectedEntry = (): DiagramEntry | undefined =>
    props.selectedSlug === undefined
      ? undefined
      : props.diagrams.find(
          (diagram: DiagramEntry): boolean => diagram.slug === props.selectedSlug,
        );

  /**
   * Defaults follow the selected entry so its row is visible on first render,
   * including SSR. With no selection the surface's designed defaults apply.
   */
  const defaultSource = (): DiagramSource =>
    selectedEntry()?.source ?? props.defaults.source;

  const defaultCategory = (): string | null => {
    const selected: DiagramEntry | undefined = selectedEntry();
    return selected !== undefined ? selected.category : props.defaults.category;
  };

  /** Overrides win over the defaults; the defaults stay reactive. */
  const sourceExpanded = (source: DiagramSource): boolean => {
    const override: boolean | undefined = disclosure.sources[source];
    if (override !== undefined) {
      return override;
    }
    return defaultSource() === source;
  };

  const categoryExpanded = (
    source: DiagramSource,
    category: string,
  ): boolean => {
    const open: string | null | undefined = disclosure.categories[source];
    if (open !== undefined) {
      return open === category;
    }
    return defaultSource() === source && defaultCategory() === category;
  };

  const resetDisclosure = (): void => {
    setDisclosure((state) => {
      state.sources = {};
      state.categories = {};
    });
  };

  const handleSearchInput = (value: string): void => {
    setQuery(value);
    const normalized: string = value.trim().toLowerCase();
    if (normalized === "") {
      resetDisclosure();
      return;
    }

    const matches: readonly DiagramEntry[] = filterDiagrams(
      props.diagrams,
      normalized,
    );
    const mermaidMatches: boolean = matches.some(
      (diagram: DiagramEntry): boolean => diagram.source === "mermaid",
    );
    const archifyMatches: boolean = matches.some(
      (diagram: DiagramEntry): boolean => diagram.source === "archify",
    );
    const firstCategory: string | null =
      MERMAID_CATEGORIES.find((category: string): boolean =>
        matches.some(
          (diagram: DiagramEntry): boolean =>
            diagram.source === "mermaid" && diagram.category === category,
        ),
      ) ?? null;

    setDisclosure((state) => {
      state.sources.mermaid = mermaidMatches;
      state.sources.archify = archifyMatches;
      state.categories.mermaid = firstCategory;
      state.categories.archify = null;
    });
  };

  const clearSearch = (): void => {
    setQuery("");
    resetDisclosure();
    searchInput?.focus();
  };

  const toggleSource = (source: DiagramSource): void => {
    const expanded: boolean = sourceExpanded(source);
    setDisclosure((state) => {
      state.sources[source] = !expanded;
    });
  };

  const toggleCategory = (source: DiagramSource, category: string): void => {
    const expanded: boolean = categoryExpanded(source, category);
    setDisclosure((state) => {
      state.categories[source] = expanded ? null : category;
      if (!expanded) {
        state.sources[source] = true;
      }
    });
  };

  return (
    <aside
      id={style.libraryPanel}
      class={[
        props.variant === "drawer" ? style.drawer : undefined,
        { [style.compact]: props.variant === "sidebar" && isStateMode() },
      ]}
    >
      <header id={style.libraryHeader}>
        <BrandLockup />
        <Switch>
          <Match when={props.variant === "drawer"}>
            <IconButton
              icon="close"
              label="Close menu"
              onClick={() => props.onClose?.()}
            />
          </Match>
          <Match when={props.variant === "sidebar"}>
            <ThemeToggle />
          </Match>
        </Switch>
      </header>

      <CreateButton noteId={createNoteId()} />
      <p id={createNoteId()} class={style.plannedNote}>
        {PLANNED_NOTE}
      </p>

      <SearchField
        label="Search diagrams"
        placeholder="Search diagrams"
        value={query()}
        onInput={handleSearchInput}
        inputRef={(element: HTMLInputElement) => {
          searchInput = element;
        }}
      />

      <div id={style.libraryMeta}>
        <span id={style.metaCount}>{props.diagrams.length} diagrams</span>
      </div>

      <hr />

      <div id={style.libraryContent}>
        <Show
          when={props.diagrams.length === 0}
          fallback={
            <Show
              when={noMatches()}
              fallback={
                <nav id={style.libraryList} aria-label="Diagram library">
                  <For each={groups()}>
                    {(group) => (
                      <div>
                        <SourceHeading
                          name={group.label}
                          count={group.diagrams.length}
                          expanded={sourceExpanded(group.source)}
                          controls={sourceRegionId(group.source)}
                          onToggle={() => toggleSource(group.source)}
                        />
                        <Show when={sourceExpanded(group.source)}>
                          <div
                            id={sourceRegionId(group.source)}
                            class={style.sourceBody}
                          >
                            <Show
                              when={group.source === "mermaid"}
                              fallback={
                                <ul>
                                  <For each={group.diagrams}>
                                    {(diagram) => (
                                      <DiagramRow
                                        title={diagram.title}
                                        typeLabel={diagram.typeLabel}
                                        href={diagramHref(diagram)}
                                        selected={props.selectedSlug === diagram.slug}
                                        onNavigate={props.onDiagramNavigate}
                                      />
                                    )}
                                  </For>
                                </ul>
                              }
                            >
                              <ul>
                                <For each={group.categories}>
                                  {(category) => (
                                    <li>
                                      <CategoryHeader
                                        name={category.name}
                                        count={category.diagrams.length}
                                        expanded={categoryExpanded(
                                          group.source,
                                          category.name,
                                        )}
                                        controls={categoryRegionId(
                                          category.name,
                                        )}
                                        onToggle={() =>
                                          toggleCategory(
                                            group.source,
                                            category.name,
                                          )
                                        }
                                      />
                                      <Show
                                        when={categoryExpanded(
                                          group.source,
                                          category.name,
                                        )}
                                      >
                                        <ul
                                          id={categoryRegionId(category.name)}
                                        >
                                          <For each={category.diagrams}>
                                            {(diagram) => (
                                              <DiagramRow
                                                title={diagram.title}
                                                typeLabel={diagram.typeLabel}
                                                href={diagramHref(diagram)}
                                                selected={props.selectedSlug === diagram.slug}
                                                onNavigate={props.onDiagramNavigate}
                                              />
                                            )}
                                          </For>
                                        </ul>
                                      </Show>
                                    </li>
                                  )}
                                </For>
                              </ul>
                            </Show>
                          </div>
                        </Show>
                      </div>
                    )}
                  </For>
                </nav>
              }
            >
              <StatePanel
                tone="noMatches"
                title="No results found"
                body={`No diagram matches "${query().trim()}".`}
                actionLabel="Clear search"
                onAction={clearSearch}
              />
            </Show>
          }
        >
          <StatePanel
            tone="empty"
            title="No diagrams yet"
            body="Diagram sources from docs/diagrams will show up here."
          />
        </Show>
      </div>

      <Show when={props.variant === "sidebar"}>
        <hr />
        <footer id={style.libraryFooter}>
          <span>Mermaid {MERMAID_VERSION}</span>
          <span>Local sources</span>
        </footer>
      </Show>
    </aside>
  );
}
