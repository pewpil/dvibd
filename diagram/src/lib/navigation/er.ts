/**
 * ER adapter for the shared Navigation panel (§19.3, §19.8).
 *
 * An entity is a node (Table badge) and a relationship is an edge. Fields are
 * resolved by the §17.16 resolver, the same one the canvas anchors use, so
 * `From` and `To` in the panel agree with the drawn endpoints.
 */
import type { ErDocument } from "../er/types";
import { resolveErFields, type ErResolvedRelationship } from "../er/fields";
import type {
  GraphViewEdge,
  GraphViewNode,
  GraphViewModel,
  NavigationCopy,
} from "./types";

const ER_COPY: NavigationCopy = {
  hint: "Select a table or relationship to preview it here.",
  nodeSection: "Tables",
  edgeSection: "Relationships",
  emptyTitle: "No entities yet",
  emptyBody: "Entity blocks in this ER diagram will show up here.",
  entityNoun: "entity",
  connectionNoun: "relationship",
};

export function fromErDocument(document: ErDocument): GraphViewModel {
  const nodes: readonly GraphViewNode[] = document.entities.map(
    (entity): GraphViewNode => ({
      id: entity.id,
      kind: "table",
      labelLines: [entity.name],
      meta: [
        `${entity.attributes.length} ${entity.attributes.length === 1 ? "field" : "fields"}`,
      ],
      fieldCount: entity.attributes.length,
    }),
  );

  const resolved: readonly ErResolvedRelationship[] =
    resolveErFields(document);

  const edges: readonly GraphViewEdge[] = resolved.map(
    (relationship): GraphViewEdge => ({
      id: relationship.id,
      from: relationship.from.entityId,
      to: relationship.to.entityId,
      // B from a source `A (B)` label names the relationship in navigation;
      // fall back to A when there is no alias (§19.3, §19.8).
      label:
        relationship.alias ??
        (relationship.displayLabel === "" ? undefined : relationship.displayLabel),
      line: relationship.lineStyle === "identifying" ? "solid" : "dashed",
      arrow: false,
      cardinalityFrom: relationship.from.cardinality,
      cardinalityTo: relationship.to.cardinality,
      fieldFrom: relationship.from.display,
      fieldTo: relationship.to.display,
    }),
  );

  return {
    kind: "er",
    nodes,
    edges,
    groups: new Map<string, string>(),
    copy: ER_COPY,
  };
}
