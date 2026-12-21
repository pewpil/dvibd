/**
 * Sequence adapter for the shared Navigation panel (§19.3, §19.5).
 *
 * Participants and actors are navigable nodes; message events are edges.
 * Notes, block frames and dividers, and rects are annotations or containers,
 * so they are not listed or selectable, consistent with state notes.
 */
import type {
  SequenceDocument,
  SequenceEvent,
  SequenceMessageEvent,
} from "../sequence/types";
import type {
  GraphViewEdge,
  GraphViewNode,
  GraphViewModel,
  NavigationCopy,
} from "./types";

const SEQUENCE_COPY: NavigationCopy = {
  hint: "Select a participant or message to preview it here.",
  nodeSection: "Participants",
  edgeSection: "Messages",
  emptyTitle: "Nothing to navigate",
  emptyBody: "This diagram has no participants or messages.",
  entityNoun: "participant",
  connectionNoun: "message",
};

function isMessageEvent(event: SequenceEvent): event is SequenceMessageEvent {
  return event.kind === "message";
}

export function fromSequenceDocument(
  document: SequenceDocument,
): GraphViewModel {
  const nodes: readonly GraphViewNode[] = document.participants.map(
    (participant): GraphViewNode => ({
      id: participant.id,
      kind: participant.kind === "actor" ? "actor" : "participant",
      labelLines:
        participant.lines.length > 0
          ? participant.lines
          : [participant.label],
    }),
  );

  const edges: readonly GraphViewEdge[] = document.events
    .filter(isMessageEvent)
    .map(
      (event: SequenceMessageEvent): GraphViewEdge => ({
        id: event.id,
        from: event.from,
        to: event.to,
        // A message with only whitespace has no label to show; a self message
        // stays an edge whose endpoints are the same participant.
        label: event.label.trim() === "" ? undefined : event.label,
        line: event.line,
        arrow: event.arrow,
      }),
    );

  return {
    kind: "sequence",
    nodes,
    edges,
    groups: new Map<string, string>(),
    copy: SEQUENCE_COPY,
  };
}
