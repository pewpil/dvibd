/**
 * The reader's shared selection helper (§19.14).
 *
 * One selection per reader: none, a node, or an edge. The raw signal keeps a
 * selection across the source view; `activeSelection` hides it when the
 * current graph no longer contains that id, so a stale id never renders a
 * preview. Callers write from event handlers only, and `centerOn` is the one
 * place a panel-originated selection scrolls the canvas.
 *
 * A Connections-list activation is the only source that stacks history: it
 * pushes the current selection onto `back` and clears `forward`. `Back` and
 * `Forward` move between those stacks and return the restored selection so
 * the reader can centre it. Every other selection source, and a slug change,
 * resets both stacks.
 */
import {
  createMemo,
  createSignal,
  type Accessor,
  type Setter,
} from "solid-js";
import { centerOnViewport } from "../lib/navigation/center";
import {
  NO_SELECTION,
  type GraphBox,
  type GraphSelection,
} from "../lib/navigation/types";

export interface GraphSelectionOptions {
  /** The canvas scroll viewport, when the graph is drawn. */
  readonly viewport: () => HTMLElement | undefined;
  readonly zoom: () => number;
  readonly boxOf: (selection: GraphSelection) => GraphBox | null;
  readonly isValid: (selection: GraphSelection) => boolean;
}

export interface GraphSelectionApi {
  readonly selection: Accessor<GraphSelection>;
  readonly activeSelection: Accessor<GraphSelection>;
  readonly canGoBack: Accessor<boolean>;
  readonly canGoForward: Accessor<boolean>;
  readonly selectNode: (id: string) => void;
  readonly selectEdge: (id: string) => void;
  readonly clear: () => void;
  /** Connections-list activation: stack history, then select the neighbour. */
  readonly followConnectionNode: (id: string) => void;
  readonly goBack: () => GraphSelection | null;
  readonly goForward: () => GraphSelection | null;
  readonly centerOn: (box: GraphBox | null) => void;
}

export function useGraphSelection(
  options: GraphSelectionOptions,
): GraphSelectionApi {
  const [selection, setSelection]: [
    Accessor<GraphSelection>,
    Setter<GraphSelection>,
  ] = createSignal<GraphSelection>(NO_SELECTION);
  const [backStack, setBackStack]: [
    Accessor<readonly GraphSelection[]>,
    Setter<readonly GraphSelection[]>,
  ] = createSignal<readonly GraphSelection[]>([]);
  const [forwardStack, setForwardStack]: [
    Accessor<readonly GraphSelection[]>,
    Setter<readonly GraphSelection[]>,
  ] = createSignal<readonly GraphSelection[]>([]);

  const activeSelection: Accessor<GraphSelection> = createMemo<GraphSelection>(
    () => (options.isValid(selection()) ? selection() : NO_SELECTION),
  );

  const canGoBack: Accessor<boolean> = createMemo<boolean>(
    () => backStack().length > 0,
  );
  const canGoForward: Accessor<boolean> = createMemo<boolean>(
    () => forwardStack().length > 0,
  );

  const resetHistory = (): void => {
    setBackStack([]);
    setForwardStack([]);
  };

  const selectNode = (id: string): void => {
    resetHistory();
    setSelection({ kind: "node", id });
  };

  const selectEdge = (id: string): void => {
    resetHistory();
    setSelection({ kind: "edge", id });
  };

  const clear = (): void => {
    resetHistory();
    setSelection(NO_SELECTION);
  };

  const followConnectionNode = (id: string): void => {
    const current: GraphSelection = activeSelection();
    // A self-relation or self-message row targets the selected item: it adds
    // no duplicate history entry.
    if (current.kind === "node" && current.id === id) {
      return;
    }
    // A new selection always clears Forward, even when the current selection
    // is stale and shows as none.
    setForwardStack([]);
    if (current.kind !== "none") {
      setBackStack((stack: readonly GraphSelection[]) => [...stack, current]);
    }
    setSelection({ kind: "node", id });
  };

  const goBack = (): GraphSelection | null => {
    const stack: readonly GraphSelection[] = backStack();
    const previous: GraphSelection | undefined = stack[stack.length - 1];
    if (previous === undefined) {
      return null;
    }
    /*
     * Push what is actually shown, not the raw id: a stale selection that the
     * current graph no longer contains must not enter history or enable
     * Forward.
     */
    const current: GraphSelection = activeSelection();
    setBackStack(stack.slice(0, -1));
    if (current.kind !== "none") {
      setForwardStack([current, ...forwardStack()]);
    }
    setSelection(previous);
    return previous;
  };

  const goForward = (): GraphSelection | null => {
    const stack: readonly GraphSelection[] = forwardStack();
    const next: GraphSelection | undefined = stack[0];
    if (next === undefined) {
      return null;
    }
    const current: GraphSelection = activeSelection();
    setForwardStack(stack.slice(1));
    if (current.kind !== "none") {
      setBackStack([...backStack(), current]);
    }
    setSelection(next);
    return next;
  };

  const centerOn = (box: GraphBox | null): void => {
    const viewport: HTMLElement | undefined = options.viewport();
    if (viewport === undefined || box === null) {
      return;
    }
    centerOnViewport(viewport, box, options.zoom());
  };

  return {
    selection,
    activeSelection,
    canGoBack,
    canGoForward,
    selectNode,
    selectEdge,
    clear,
    followConnectionNode,
    goBack,
    goForward,
    centerOn,
  };
}
