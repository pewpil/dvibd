/** Flowchart adapter for the shared Navigation panel (§19.3). */
import type { FlowDocument } from "../flowchart/types";
import type {
  GraphViewModel,
  GraphViewEdge,
  GraphViewNode,
  NavigationCopy,
} from "./types";

const FLOW_COPY: NavigationCopy = {
  hint: "Select a node or edge to preview it here.",
  nodeSection: "Nodes",
  edgeSection: "Edges",
  emptyTitle: "Nothing to navigate",
  emptyBody: "This diagram has no nodes or edges.",
  entityNoun: "node",
  connectionNoun: "edge",
};

/**
 * `FlowShape` rectangle, diamond, and cylinder map to Process, Decision, and
 * Database. The terminator is not distinguished because the model cannot tell
 * it apart, so no Terminator badge is invented.
 */
export function fromFlowDocument(document: FlowDocument): GraphViewModel {
  const groups: Map<string, string> = new Map<string, string>();
  for (const group of document.groups) {
    groups.set(group.id, group.label);
  }

  const nodes: readonly GraphViewNode[] = document.nodes.map(
    (node): GraphViewNode => ({
      id: node.id,
      kind:
        node.shape === "diamond"
          ? "decision"
          : node.shape === "cylinder"
            ? "database"
            : "process",
      labelLines: node.lines.length > 0 ? node.lines : [node.id],
      group: node.groupId === null ? undefined : groups.get(node.groupId),
    }),
  );

  const edges: readonly GraphViewEdge[] = document.edges.map(
    (edge): GraphViewEdge => ({
      id: edge.id,
      from: edge.from.id,
      to: edge.to.id,
      label: edge.label ?? undefined,
      line: edge.line === "dotted" ? "dashed" : "solid",
      arrow: edge.arrow,
      fromKind: edge.from.kind,
      toKind: edge.to.kind,
    }),
  );

  return { kind: "flow", nodes, edges, groups, copy: FLOW_COPY };
}
