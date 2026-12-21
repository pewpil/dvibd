/**
 * Selection bounding boxes for centring (§19.10).
 *
 * A node box is its own geometry. An edge box is the union of its routed
 * points and its label box. ER layout coordinates are viewBox coordinates
 * offset by the layout bounds, because `ErView` draws them inside
 * `${minX} ${minY} ${width} ${height}`.
 */
import type {
  FlowLayout,
  FlowPositionedEdge,
  FlowPositionedNode,
} from "../flowchart/types";
import type {
  StateLayout,
  StatePositionedMarker,
  StatePositionedNode,
  StatePositionedTransition,
} from "../state/layout";
import type {
  ErLayout,
  ErPositionedEntity,
  ErPositionedRelationship,
} from "../er/types";
import type {
  ArchitectureLayout,
  ArchitecturePositionedEdge,
  ArchitecturePositionedJunction,
  ArchitecturePositionedService,
} from "../architecture/types";
import { DEFAULT_SEQUENCE_METRICS } from "../sequence/metrics";
import type {
  SequenceLayout,
  SequencePositionedMessage,
  SequencePositionedParticipant,
} from "../sequence/types";
import type { GraphBox, GraphSelection } from "./types";
import { markerNodeId, stateNodeId } from "./state";

interface Point {
  readonly x: number;
  readonly y: number;
}

function pointBox(point: Point): GraphBox {
  return { x: point.x, y: point.y, width: 0, height: 0 };
}

function rectBox(
  x: number,
  y: number,
  width: number,
  height: number,
): GraphBox {
  return { x, y, width, height };
}

/** Union of boxes; null for an empty list. */
export function unionBoxes(boxes: readonly GraphBox[]): GraphBox | null {
  if (boxes.length === 0) {
    return null;
  }
  let minX: number = boxes[0].x;
  let minY: number = boxes[0].y;
  let maxX: number = boxes[0].x + boxes[0].width;
  let maxY: number = boxes[0].y + boxes[0].height;
  for (const box of boxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  return rectBox(minX, minY, maxX - minX, maxY - minY);
}

function pointsAndLabelBox(
  points: readonly Point[],
  label: GraphBox | null,
): GraphBox | null {
  const boxes: GraphBox[] = points.map(
    (point: Point): GraphBox => pointBox(point),
  );
  if (label !== null) {
    boxes.push(label);
  }
  return unionBoxes(boxes);
}

/** Bounding box of a flowchart node or edge selection. */
export function flowSelectionBox(
  layout: FlowLayout,
  selection: GraphSelection,
): GraphBox | null {
  if (selection.kind === "node") {
    const node: FlowPositionedNode | undefined = layout.nodes.find(
      (candidate: FlowPositionedNode): boolean =>
        candidate.id === selection.id,
    );
    return node === undefined
      ? null
      : rectBox(node.x, node.y, node.width, node.height);
  }
  if (selection.kind === "edge") {
    const edge: FlowPositionedEdge | undefined = layout.edges.find(
      (candidate: FlowPositionedEdge): boolean =>
        candidate.id === selection.id,
    );
    if (edge === undefined) {
      return null;
    }
    const label: GraphBox | null =
      edge.label === null
        ? null
        : rectBox(
            edge.label.x,
            edge.label.y,
            edge.label.width,
            edge.label.height,
          );
    return pointsAndLabelBox(edge.points, label);
  }
  return null;
}

/** Bounding box of a state, marker, or transition selection. */
export function stateSelectionBox(
  layout: StateLayout,
  selection: GraphSelection,
): GraphBox | null {
  if (selection.kind === "node") {
    const state: StatePositionedNode | undefined = layout.states.find(
      (candidate: StatePositionedNode): boolean =>
        stateNodeId(candidate.id) === selection.id,
    );
    if (state !== undefined) {
      return rectBox(state.x, state.y, state.width, state.height);
    }
    const marker: StatePositionedMarker | undefined = layout.markers.find(
      (candidate: StatePositionedMarker): boolean =>
        markerNodeId(candidate.id) === selection.id,
    );
    return marker === undefined
      ? null
      : rectBox(marker.x, marker.y, marker.width, marker.height);
  }
  if (selection.kind === "edge") {
    const transition: StatePositionedTransition | undefined =
      layout.transitions.find(
        (candidate: StatePositionedTransition): boolean =>
          candidate.id === selection.id,
      );
    if (transition === undefined) {
      return null;
    }
    const label: GraphBox | null =
      transition.label === null
        ? null
        : rectBox(
            transition.label.x,
            transition.label.y,
            transition.label.width,
            transition.label.height,
          );
    return pointsAndLabelBox(transition.points, label);
  }
  return null;
}

/**
 * Bounding box of an architecture service, junction, or connection selection.
 * Architecture edges are drawn in the layout's own coordinate space; their
 * label is not positioned by the layout, so only the routed points count.
 */
export function architectureSelectionBox(
  layout: ArchitectureLayout,
  selection: GraphSelection,
): GraphBox | null {
  if (selection.kind === "node") {
    const service: ArchitecturePositionedService | undefined =
      layout.services.find(
        (candidate: ArchitecturePositionedService): boolean =>
          candidate.id === selection.id,
      );
    if (service !== undefined) {
      return rectBox(service.x, service.y, service.width, service.height);
    }
    const junction: ArchitecturePositionedJunction | undefined =
      layout.junctions.find(
        (candidate: ArchitecturePositionedJunction): boolean =>
          candidate.id === selection.id,
      );
    return junction === undefined
      ? null
      : rectBox(junction.x, junction.y, junction.width, junction.height);
  }
  if (selection.kind === "edge") {
    const edge: ArchitecturePositionedEdge | undefined = layout.edges.find(
      (candidate: ArchitecturePositionedEdge): boolean =>
        candidate.id === selection.id,
    );
    return edge === undefined ? null : unionBoxes(edge.points.map(pointBox));
  }
  return null;
}

/**
 * Bounding box of a sequence participant header or message selection
 * (§19.10). A participant box is its header; a message box unions the path
 * geometry, the label text box, and the number badge when present. A self
 * message's loop size comes from DEFAULT_SEQUENCE_METRICS because the layout
 * does not repeat it on the positioned message.
 */
export function sequenceSelectionBox(
  layout: SequenceLayout,
  selection: GraphSelection,
): GraphBox | null {
  if (selection.kind === "node") {
    const participant: SequencePositionedParticipant | undefined =
      layout.participants.find(
        (candidate: SequencePositionedParticipant): boolean =>
          candidate.id === selection.id,
      );
    return participant === undefined
      ? null
      : rectBox(
          participant.x - participant.width / 2,
          participant.y,
          participant.width,
          participant.height,
        );
  }
  if (selection.kind === "edge") {
    const message: SequencePositionedMessage | undefined =
      layout.messages.find(
        (candidate: SequencePositionedMessage): boolean =>
          candidate.id === selection.id,
      );
    if (message === undefined) {
      return null;
    }
    const path: GraphBox = message.self
      ? rectBox(
          message.x1,
          message.y,
          DEFAULT_SEQUENCE_METRICS.selfLoopWidth,
          DEFAULT_SEQUENCE_METRICS.selfLoopHeight,
        )
      : rectBox(
          Math.min(message.x1, message.x2),
          message.y,
          Math.abs(message.x2 - message.x1),
          0,
        );
    const label: GraphBox = rectBox(
      message.labelAnchor === "middle"
        ? message.labelX - message.labelWidth / 2
        : message.labelX,
      message.labelY,
      message.labelWidth,
      message.labelHeight,
    );
    const boxes: GraphBox[] = [path, label];
    if (message.badge !== null) {
      boxes.push(
        rectBox(
          message.badge.x,
          message.badge.y,
          message.badge.size,
          message.badge.size,
        ),
      );
    }
    return unionBoxes(boxes);
  }
  return null;
}

/**
 * Bounding box of an ER table or relationship selection, expressed in the
 * canvas's own coordinates (viewBox origin removed).
 */
export function erSelectionBox(
  layout: ErLayout,
  selection: GraphSelection,
): GraphBox | null {
  const originX: number = layout.bounds.minX;
  const originY: number = layout.bounds.minY;

  if (selection.kind === "node") {
    const entity: ErPositionedEntity | undefined = layout.entities.find(
      (candidate: ErPositionedEntity): boolean =>
        candidate.id === selection.id,
    );
    return entity === undefined
      ? null
      : rectBox(entity.x - originX, entity.y - originY, entity.width, entity.height);
  }
  if (selection.kind === "edge") {
    const relationship: ErPositionedRelationship | undefined =
      layout.relationships.find(
        (candidate: ErPositionedRelationship): boolean =>
          candidate.id === selection.id,
      );
    if (relationship === undefined) {
      return null;
    }
    const label: GraphBox | null =
      relationship.label === null
        ? null
        : rectBox(
            relationship.label.x - originX,
            relationship.label.y - originY,
            relationship.label.width,
            relationship.label.height,
          );
    const points: readonly Point[] = relationship.points.map(
      (point: Point): Point => ({
        x: point.x - originX,
        y: point.y - originY,
      }),
    );
    const routed: GraphBox | null = pointsAndLabelBox(points, label);
    const boxes: GraphBox[] = [
      pointBox({
        x: relationship.from.x - originX,
        y: relationship.from.y - originY,
      }),
      pointBox({
        x: relationship.to.x - originX,
        y: relationship.to.y - originY,
      }),
    ];
    if (routed !== null) {
      boxes.push(routed);
    }
    return unionBoxes(boxes);
  }
  return null;
}
