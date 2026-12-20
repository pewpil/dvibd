/**
 * State adapter for the shared Navigation panel (§19.3, §19.7).
 *
 * States and `[*]` markers are both navigable nodes. Markers are labelled
 * `Start`/`End` and get their own badges, so transitions to and from them stay
 * navigable. Notes are annotations and are not listed or selectable.
 */
import type {
  StateDocument,
  StateEndpoint,
  StateMarkerKind,
} from "../state/types";
import type {
  GraphNodeKind,
  GraphViewEdge,
  GraphViewNode,
  GraphViewModel,
  NavigationCopy,
} from "./types";

const STATE_COPY: NavigationCopy = {
  hint: "Select a state or transition to preview it here.",
  nodeSection: "Nodes",
  edgeSection: "Edges",
  emptyTitle: "Nothing to navigate",
  emptyBody: "This diagram has no nodes or edges.",
  entityNoun: "state",
  connectionNoun: "transition",
};

const STATE_PREFIX: string = "state:";
const MARKER_PREFIX: string = "marker:";

/** Namespaced node id for a named state. */
export function stateNodeId(id: string): string {
  return `${STATE_PREFIX}${id}`;
}

/** Namespaced node id for a start/end marker. */
export function markerNodeId(id: string): string {
  return `${MARKER_PREFIX}${id}`;
}

/** Namespaced node id for a transition endpoint. */
export function stateEndpointNodeId(endpoint: StateEndpoint): string {
  return endpoint.kind === "state"
    ? stateNodeId(endpoint.id)
    : markerNodeId(endpoint.id);
}

function stateKind(kind: "state" | "composite" | "choice" | "fork" | "join"): GraphNodeKind {
  switch (kind) {
    case "state":
      return "simple";
    case "composite":
      return "composite";
    case "choice":
      return "choice";
    case "fork":
    case "join":
      return "fork-join";
  }
}

function markerBadge(kind: StateMarkerKind): GraphNodeKind {
  return kind === "start" ? "start" : "end";
}

export function fromStateDocument(document: StateDocument): GraphViewModel {
  const nodes: GraphViewNode[] = [];

  for (const state of document.states) {
    nodes.push({
      id: stateNodeId(state.id),
      kind: stateKind(state.kind),
      labelLines: state.lines.length > 0 ? state.lines : [state.label],
    });
  }

  for (const marker of document.markers) {
    nodes.push({
      id: markerNodeId(marker.id),
      kind: markerBadge(marker.kind),
      labelLines: [marker.kind === "start" ? "Start" : "End"],
      meta: [marker.kind === "start" ? "Initial marker" : "Final marker"],
    });
  }

  const edges: readonly GraphViewEdge[] = document.transitions.map(
    (transition): GraphViewEdge => ({
      id: transition.id,
      from: stateEndpointNodeId(transition.from),
      to: stateEndpointNodeId(transition.to),
      label: transition.label ?? undefined,
      line: "solid",
      arrow: true,
    }),
  );

  return {
    kind: "state",
    nodes,
    edges,
    groups: new Map<string, string>(),
    copy: STATE_COPY,
  };
}
