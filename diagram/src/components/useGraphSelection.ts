/**
 * The reader's shared selection helper (§19.14).
 *
 * One selection per reader: none, a node, or an edge. The raw signal keeps a
 * selection across the source view; `activeSelection` hides it when the
 * current graph no longer contains that id, so a stale id never renders a
 * preview. Callers write from event handlers only, and `centerOn` is the one
 * place a panel-originated selection scrolls the canvas.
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
  readonly selectNode: (id: string) => void;
  readonly selectEdge: (id: string) => void;
  readonly clear: () => void;
  readonly centerOn: (box: GraphBox | null) => void;
}

export function useGraphSelection(
  options: GraphSelectionOptions,
): GraphSelectionApi {
  const [selection, setSelection]: [
    Accessor<GraphSelection>,
    Setter<GraphSelection>,
  ] = createSignal<GraphSelection>(NO_SELECTION);

  const activeSelection: Accessor<GraphSelection> = createMemo<GraphSelection>(
    () => (options.isValid(selection()) ? selection() : NO_SELECTION),
  );

  const selectNode = (id: string): void => {
    setSelection({ kind: "node", id });
  };

  const selectEdge = (id: string): void => {
    setSelection({ kind: "edge", id });
  };

  const clear = (): void => {
    setSelection(NO_SELECTION);
  };

  const centerOn = (box: GraphBox | null): void => {
    const viewport: HTMLElement | undefined = options.viewport();
    if (viewport === undefined || box === null) {
      return;
    }
    centerOnViewport(viewport, box, options.zoom());
  };

  return { selection, activeSelection, selectNode, selectEdge, clear, centerOn };
}
