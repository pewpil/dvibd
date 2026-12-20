/**
 * Architecture adapter for the shared Navigation panel.
 *
 * Services and junctions are navigable nodes; group frames stay informational
 * containers, exactly like flowchart subgraphs. Edges keep their declared
 * from/to order. `arrow` is a summary of the two Mermaid arrow flags
 * (`startArrow || endArrow`) because the generic row has one arrow slot; a
 * start-only edge still lists `from` to `to` and its travel direction follows
 * the selected endpoint, not the arrowhead.
 */
import type { ArchitectureDocument } from "../architecture/types";
import type {
  GraphViewEdge,
  GraphViewNode,
  GraphViewModel,
  NavigationCopy,
} from "./types";

const ARCHITECTURE_COPY: NavigationCopy = {
  hint: "Select a service or connection to preview it here.",
  nodeSection: "Services",
  edgeSection: "Connections",
  emptyTitle: "Nothing to navigate",
  emptyBody: "This diagram has no services or connections.",
  entityNoun: "node",
  connectionNoun: "connection",
  noConnectionsBody: "This node has no connections.",
};

export function fromArchitectureDocument(
  document: ArchitectureDocument,
): GraphViewModel {
  const groups: Map<string, string> = new Map<string, string>();
  for (const group of document.groups) {
    groups.set(group.id, group.title);
  }

  const nodes: GraphViewNode[] = [];
  for (const service of document.services) {
    nodes.push({
      id: service.id,
      kind: "service",
      labelLines: [service.title],
      meta: service.icon === null ? undefined : [`Icon: ${service.icon}`],
      group:
        service.groupId === null ? undefined : groups.get(service.groupId),
    });
  }
  for (const junction of document.junctions) {
    nodes.push({
      id: junction.id,
      kind: "junction",
      labelLines: [junction.id],
      meta: ["Routing junction"],
      group:
        junction.groupId === null ? undefined : groups.get(junction.groupId),
    });
  }

  const edges: GraphViewEdge[] = document.edges.map(
    (edge): GraphViewEdge => ({
      id: edge.id,
      from: edge.from.id,
      to: edge.to.id,
      label: edge.label ?? undefined,
      line: "solid",
      arrow: edge.startArrow || edge.endArrow,
      fromKind: edge.from.group ? "group" : "node",
      toKind: edge.to.group ? "group" : "node",
    }),
  );

  return {
    kind: "architecture",
    nodes,
    edges,
    groups,
    copy: ARCHITECTURE_COPY,
  };
}
