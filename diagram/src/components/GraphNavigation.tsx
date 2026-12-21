import type { JSX } from "@solidjs/web";
import { createMemo, For, Match, onSettled, Show, Switch } from "solid-js";
import type { ErCardinality } from "../lib/er/types";
import CanvasControl from "./CanvasControl";
import ErEdgeGlyph from "./ErEdgeGlyph";
import Glyph from "./Glyph";
import ShapeBadge from "./ShapeBadge";
import {
  cardinalityLabel,
  cardinalitySummary,
  directionLabel,
  endpointDescriptor,
  incidentEdges,
  isEdgeSelected,
  isNodeSelected,
  lineStyleLabel,
  neighborId,
  nodeById,
  nodeLabel,
  type ConnectionDirection,
  type EndpointDescriptor,
  type GraphKind,
  type GraphSelection,
  type GraphViewEdge,
  type GraphViewModel,
  type GraphViewNode,
  type IncidentEdge,
} from "../lib/navigation/types";
import style from "../styles/components/GraphNavigation.module.css";

export interface GraphNavigationProps {
  model: GraphViewModel;
  selection: GraphSelection;
  /** Namespaces this panel's DOM ids across the aside and the drawer. */
  idPrefix: string;
  variant: "aside" | "drawer";
  /** Panel-originated node activation: select, then centre. */
  onActivateNode: (id: string) => void;
  /** Panel-originated edge activation: select, then centre. */
  onActivateEdge: (id: string) => void;
  /** Connections-list neighbour activation: stack history, then centre. */
  onActivateConnectionNode: (id: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onClear: () => void;
}

function countLabel(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

/** The preview count noun follows the reader (§19.5). */
function connectionCountNoun(kind: GraphKind): string {
  switch (kind) {
    case "er":
      return "relationship";
    case "sequence":
      return "message";
    default:
      return "connection";
  }
}

function travelGlyphName(
  direction: ConnectionDirection,
): "travel-in" | "travel-out" | "travel-self" {
  switch (direction) {
    case "incoming":
      return "travel-in";
    case "outgoing":
      return "travel-out";
    case "self":
      return "travel-self";
  }
}

function TravelGlyph(props: { direction: ConnectionDirection }): JSX.Element {
  return (
    <span id={style.travelGlyph} aria-hidden="true">
      <Glyph name={travelGlyphName(props.direction)} />
    </span>
  );
}

function DirectionWord(props: { direction: ConnectionDirection }): JSX.Element {
  return (
    <span id={style.directionWord}>
      <TravelGlyph direction={props.direction} />
      {directionLabel(props.direction)}
    </span>
  );
}

interface RowContentProps {
  edge: GraphViewEdge;
  direction: ConnectionDirection;
  neighbor: EndpointDescriptor;
}

/** The shared visual body of a non-ER connection row. */
function RowContent(props: RowContentProps): JSX.Element {
  return (
    <span id={style.rowContent}>
      <Show when={props.edge.label}>
        {(label) => <span id={style.rowChip}>{label()}</span>}
      </Show>
      <span id={style.rowMetaRow}>
        <DirectionWord direction={props.direction} />
        <span id={style.rowLine}>
          {props.edge.line === "solid" ? "Solid" : "Dashed"}
        </span>
        <span id={style.rowArrow}>
          {props.edge.arrow ? "Arrow" : "No arrow"}
        </span>
      </span>
      <span id={style.rowNeighborBadge}>
        <ShapeBadge kind={props.neighbor.badge} />
      </span>
      <span id={style.rowNeighborLabel}>{props.neighbor.label}</span>
    </span>
  );
}

function rowName(
  edge: GraphViewEdge,
  direction: ConnectionDirection,
  neighbor: EndpointDescriptor,
): string {
  const parts: string[] = [directionLabel(direction), neighbor.label];
  if (edge.label !== undefined) {
    parts.push(`label ${edge.label}`);
  }
  parts.push(edge.line === "solid" ? "Solid" : "Dashed");
  parts.push(edge.arrow ? "Arrow" : "No arrow");
  return parts.join(", ");
}

/** One incident edge of a selected flowchart/state node. */
function ConnectionRow(props: {
  model: GraphViewModel;
  nodeId: string;
  item: IncidentEdge;
  onActivateConnectionNode: (id: string) => void;
}): JSX.Element {
  const neighbor = (): EndpointDescriptor => {
    const target: string = neighborId(props.item.edge, props.nodeId);
    const endpointKind =
      props.item.direction === "incoming"
        ? props.item.edge.fromKind
        : props.item.edge.toKind;
    return endpointDescriptor(props.model, target, endpointKind);
  };

  return (
    <Switch>
      <Match when={neighbor().kind === "group"}>
        <div
          id={style.connectionRow}
          class={{
            [style.rowInformational]: true,
            [style.stackedRow]: props.model.kind !== "er",
          }}
          data-edge-id={props.item.edge.id}
          aria-disabled="true"
        >
          <RowContent
            edge={props.item.edge}
            direction={props.item.direction}
            neighbor={neighbor()}
          />
        </div>
      </Match>
      <Match when={neighbor().kind === "missing"}>
        <button
          id={style.connectionRow}
          class={{ [style.stackedRow]: props.model.kind !== "er" }}
          type="button"
          data-edge-id={props.item.edge.id}
          disabled
        >
          <RowContent
            edge={props.item.edge}
            direction={props.item.direction}
            neighbor={neighbor()}
          />
        </button>
      </Match>
      <Match when={neighbor().kind === "node"}>
        <button
          id={style.connectionRow}
          class={{ [style.stackedRow]: props.model.kind !== "er" }}
          type="button"
          data-edge-id={props.item.edge.id}
          aria-label={rowName(props.item.edge, props.item.direction, neighbor())}
          onClick={() => props.onActivateConnectionNode(neighbor().id)}
        >
          <RowContent
            edge={props.item.edge}
            direction={props.item.direction}
            neighbor={neighbor()}
          />
        </button>
      </Match>
    </Switch>
  );
}

/**
 * One incident relationship of a selected ER table. The selected table's
 * field is always on the left; a row reversed relative to the stored
 * relationship rotates the glyph instead of redrawing it (§17.16, §19.8).
 */
function ErConnectionRow(props: {
  model: GraphViewModel;
  nodeId: string;
  edge: GraphViewEdge;
  onActivateConnectionNode: (id: string) => void;
}): JSX.Element {
  const reversed = (): boolean =>
    props.edge.from !== props.edge.to && props.edge.to === props.nodeId;
  const leftField = (): string =>
    (reversed() ? props.edge.fieldTo : props.edge.fieldFrom) ?? "";
  const rightField = (): string =>
    (reversed() ? props.edge.fieldFrom : props.edge.fieldTo) ?? "";
  const leftCardinality = (): ErCardinality | undefined =>
    reversed() ? props.edge.cardinalityTo : props.edge.cardinalityFrom;
  const rightCardinality = (): ErCardinality | undefined =>
    reversed() ? props.edge.cardinalityFrom : props.edge.cardinalityTo;
  const other = (): EndpointDescriptor =>
    endpointDescriptor(
      props.model,
      props.edge.from === props.nodeId ? props.edge.to : props.edge.from,
      undefined,
    );
  const name = (): string => {
    const from: string =
      leftCardinality() === undefined
        ? ""
        : `${cardinalityLabel(leftCardinality() as ErCardinality)} `;
    const rightLabel: string =
      rightCardinality() === undefined
        ? ""
        : cardinalityLabel(rightCardinality() as ErCardinality);
    const to: string =
      rightLabel === ""
        ? ""
        : ` to ${rightLabel.charAt(0).toLowerCase()}${rightLabel.slice(1)}`;
    const label: string =
      props.edge.label === undefined ? "" : `, ${props.edge.label}`;
    return `${from}${leftField()}${to} ${rightField()}${label}`;
  };

  return (
    <button
      id={style.connectionRow}
      class={style.erRow}
      type="button"
      data-edge-id={props.edge.id}
      aria-label={name()}
      disabled={other().kind !== "node"}
      onClick={() => props.onActivateConnectionNode(other().id)}
    >
      <span id={style.erLabelRow}>
        <Show when={props.edge.label}>
          {(label) => <span id={style.erLabelText}>{label()}</span>}
        </Show>
      </span>
      <span id={style.erFieldRow}>
        <span id={style.erField}>{leftField()}</span>
        <span id={style.erGlyph}>
          <ErEdgeGlyph
            from={props.edge.cardinalityFrom}
            to={props.edge.cardinalityTo}
            line={props.edge.line}
            reversed={reversed()}
          />
        </span>
        <span id={style.erField}>{rightField()}</span>
      </span>
    </button>
  );
}

/** One from/to endpoint of a selected non-ER edge. */
function EndpointRow(props: {
  model: GraphViewModel;
  edge: GraphViewEdge;
  side: "from" | "to";
  onActivateNode: (id: string) => void;
}): JSX.Element {
  const id = (): string => (props.side === "from" ? props.edge.from : props.edge.to);
  const role = (): string => (props.side === "from" ? "From" : "To");
  const descriptor = (): EndpointDescriptor =>
    endpointDescriptor(
      props.model,
      id(),
      props.side === "from" ? props.edge.fromKind : props.edge.toKind,
    );

  return (
    <Switch>
      <Match when={descriptor().kind === "group"}>
        <div
          id={style.endpointRow}
          class={style.rowInformational}
          aria-disabled="true"
        >
          <span id={style.endpointRole}>{role()}</span>
          <span id={style.endpointBadge}>
            <ShapeBadge kind={descriptor().badge} />
          </span>
          <span id={style.endpointLabel}>{descriptor().label}</span>
        </div>
      </Match>
      <Match when={descriptor().kind === "missing"}>
        <button id={style.endpointRow} type="button" disabled>
          <span id={style.endpointRole}>{role()}</span>
          <span id={style.endpointLabel}>Unknown</span>
        </button>
      </Match>
      <Match when={descriptor().kind === "node"}>
        <button
          id={style.endpointRow}
          type="button"
          aria-label={`${role()} ${descriptor().label}`}
          onClick={() => props.onActivateNode(id())}
        >
          <span id={style.endpointRole}>{role()}</span>
          <span id={style.endpointBadge}>
            <ShapeBadge kind={descriptor().badge} />
          </span>
          <span id={style.endpointLabel}>{descriptor().label}</span>
        </button>
      </Match>
    </Switch>
  );
}

interface ErEndpointEntry {
  readonly role: string;
  readonly entityId: string;
  readonly field: string;
}

/** The ER endpoint rows: two rows, or one for a self-relation (§19.8). */
function ErEndpointRows(props: {
  model: GraphViewModel;
  edge: GraphViewEdge;
  onActivateNode: (id: string) => void;
}): JSX.Element {
  const selfRelated = (): boolean => props.edge.from === props.edge.to;
  const entries = (): readonly ErEndpointEntry[] =>
    selfRelated()
      ? [
          {
            role: `Self-relation at ${nodeLabel(props.model, props.edge.from)}`,
            entityId: props.edge.from,
            field: `${props.edge.fieldFrom ?? ""} to ${props.edge.fieldTo ?? ""}`,
          },
        ]
      : [
          {
            role: "From",
            entityId: props.edge.from,
            field: props.edge.fieldFrom ?? "",
          },
          {
            role: "To",
            entityId: props.edge.to,
            field: props.edge.fieldTo ?? "",
          },
        ];

  return (
    <For each={entries()}>
      {(entry) => (
        <button
          id={style.endpointRow}
          type="button"
          aria-label={`${entry.role} ${entry.field}`}
          onClick={() => props.onActivateNode(entry.entityId)}
        >
          <span id={style.endpointRole}>{entry.role}</span>
          <span id={style.endpointBadge}>
            <ShapeBadge kind="table" />
          </span>
          <span id={style.endpointLabel}>{entry.field}</span>
        </button>
      )}
    </For>
  );
}

interface OutlineEdgeEntry {
  readonly id: string;
  readonly label: string;
  readonly meta: string;
}

function outlineEdge(edge: GraphViewEdge, model: GraphViewModel): OutlineEdgeEntry {
  const from: string =
    model.kind === "er"
      ? (edge.fieldFrom ?? nodeLabel(model, edge.from))
      : endpointDescriptor(model, edge.from, edge.fromKind).label;
  const to: string =
    model.kind === "er"
      ? (edge.fieldTo ?? nodeLabel(model, edge.to))
      : endpointDescriptor(model, edge.to, edge.toKind).label;
  return {
    id: edge.id,
    label: edge.label ?? "No label",
    meta: `${from} → ${to}`,
  };
}

/**
 * The shared Navigation panel (§19). One panel is rendered in the reader's
 * right aside and one inside the modal drawer; each instance is a
 * complementary landmark labelled by its own `Navigation` heading, and both
 * read the same selection. The panel is styled content, not a component that
 * hides its children: every state, row, preview, and list lives here.
 */
export default function GraphNavigation(
  props: GraphNavigationProps,
): JSX.Element {
  let headingElement: HTMLHeadingElement | undefined;
  let backButton: HTMLButtonElement | undefined;
  let forwardButton: HTMLButtonElement | undefined;

  const headingId = (): string => `${props.idPrefix}-heading`;
  const previewHeadingId = (): string => `${props.idPrefix}-preview`;
  const connectionsHeadingId = (): string => `${props.idPrefix}-connections`;
  const endpointsHeadingId = (): string => `${props.idPrefix}-endpoints`;

  const hasGraph = createMemo<boolean>(
    () => props.model.nodes.length > 0 || props.model.edges.length > 0,
  );

  const selectedNode = createMemo<GraphViewNode | undefined>(() => {
    const selection: GraphSelection = props.selection;
    if (selection.kind !== "node") {
      return undefined;
    }
    return nodeById(props.model, selection.id);
  });

  const selectedEdge = createMemo<GraphViewEdge | undefined>(() => {
    const selection: GraphSelection = props.selection;
    if (selection.kind !== "edge") {
      return undefined;
    }
    return props.model.edges.find(
      (edge: GraphViewEdge): boolean => edge.id === selection.id,
    );
  });

  const hasSelection = createMemo<boolean>(
    () => selectedNode() !== undefined || selectedEdge() !== undefined,
  );

  const connections = createMemo<readonly IncidentEdge[]>(() => {
    const node: GraphViewNode | undefined = selectedNode();
    return node === undefined ? [] : incidentEdges(props.model, node.id);
  });

  const focusHeading = (): void => {
    headingElement?.focus();
  };

  const activateNode = (id: string): void => {
    props.onActivateNode(id);
    focusHeading();
  };

  const activateEdge = (id: string): void => {
    props.onActivateEdge(id);
    focusHeading();
  };

  const activateConnectionNode = (id: string): void => {
    props.onActivateConnectionNode(id);
    focusHeading();
  };

  /*
   * After a history move, focus stays on the pressed control while it is still
   * enabled, otherwise it moves to the heading (§19.11). The stacks update in
   * a transition, so the decision runs once the update settles.
   */
  const goBack = (): void => {
    props.onBack();
    onSettled(() => {
      if (props.canGoBack) {
        backButton?.focus();
      } else {
        focusHeading();
      }
    });
  };

  const goForward = (): void => {
    props.onForward();
    onSettled(() => {
      if (props.canGoForward) {
        forwardButton?.focus();
      } else {
        focusHeading();
      }
    });
  };

  return (
    <aside
      id={style.navigationPanel}
      class={{ [style.drawerPanel]: props.variant === "drawer" }}
      aria-labelledby={headingId()}
    >
      <div id={style.headingRow}>
        <h2
          id={headingId()}
          class={style.heading}
          tabindex="-1"
          ref={(element: HTMLHeadingElement) => {
            headingElement = element;
          }}
        >
          Navigation
        </h2>
        <div id={style.historyControls}>
          <CanvasControl
            icon="travel-in"
            label="Back"
            disabled={!props.canGoBack}
            onClick={goBack}
            buttonRef={(element: HTMLButtonElement) => {
              backButton = element;
            }}
          />
          <CanvasControl
            icon="travel-out"
            label="Forward"
            disabled={!props.canGoForward}
            onClick={goForward}
            buttonRef={(element: HTMLButtonElement) => {
              forwardButton = element;
            }}
          />
        </div>
      </div>

      <Show
        when={hasGraph()}
        fallback={
          <div id={style.emptyState}>
            <p id={style.emptyTitle}>{props.model.copy.emptyTitle}</p>
            <p id={style.emptyBody}>{props.model.copy.emptyBody}</p>
          </div>
        }
      >
        <Show when={!hasSelection()}>
          <p id={style.hint}>{props.model.copy.hint}</p>
        </Show>

        <div id={style.outline} data-model-kind={props.model.kind}>
          <details id={style.outlineSection}>
            <summary id={style.outlineSummary}>
              <span>{props.model.copy.nodeSection}</span>
              <span id={style.outlineCount}>{props.model.nodes.length}</span>
            </summary>
            <ul id={style.outlineList}>
              <For each={props.model.nodes}>
                {(node) => (
                  <li>
                    <button
                      id={style.outlineRow}
                      class={{ [style.flowRow]: props.model.kind === "flow" }}
                      type="button"
                      aria-label={node.labelLines.join(" ")}
                      aria-current={
                        isNodeSelected(props.selection, node.id)
                          ? "true"
                          : undefined
                      }
                      onClick={() => activateNode(node.id)}
                    >
                      <ShapeBadge kind={node.kind} />
                      <span id={style.outlineLabel}>
                        {node.labelLines.join(" ")}
                      </span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </details>

          <details id={style.outlineSection}>
            <summary id={style.outlineSummary}>
              <span>{props.model.copy.edgeSection}</span>
              <span id={style.outlineCount}>{props.model.edges.length}</span>
            </summary>
            <ul id={style.outlineList}>
              <For each={props.model.edges}>
                {(edge) => {
                  const entry = (): OutlineEdgeEntry =>
                    outlineEdge(edge, props.model);
                  return (
                    <li>
                      <button
                        id={style.outlineRow}
                        class={{
                          [style.flowRow]: props.model.kind === "flow",
                          [style.erRelationshipRow]:
                            props.model.kind === "er",
                        }}
                        type="button"
                        aria-current={
                          isEdgeSelected(props.selection, edge.id)
                            ? "true"
                            : undefined
                        }
                        aria-label={`${entry().label}, ${entry().meta}, ${
                          edge.line === "solid" ? "Solid" : "Dashed"
                        }`}
                        onClick={() => activateEdge(edge.id)}
                      >
                        <span id={style.outlineEdgeStyle}>
                          {edge.line === "solid" ? "Solid" : "Dashed"}
                        </span>
                        <span id={style.outlineLabel}>{entry().label}</span>
                        <span id={style.outlineEdgeEnds}>{entry().meta}</span>
                      </button>
                    </li>
                  );
                }}
              </For>
            </ul>
          </details>
        </div>

        <Show when={selectedNode()}>
          {(node) => (
            <section id={style.preview} aria-labelledby={previewHeadingId()}>
              <h3 id={previewHeadingId()} class={style.sectionHeading}>
                Preview
              </h3>
              <div id={style.previewCard}>
                <ShapeBadge kind={node().kind} />
                <div id={style.previewLabel}>
                  <For each={node().labelLines}>
                    {(line) => <p>{line}</p>}
                  </For>
                </div>
                <div id={style.previewMeta}>
                  <For each={node().meta ?? []}>
                    {(line) => <span>{line}</span>}
                  </For>
                  <Show when={node().group}>
                    {(group) => <span>Group: {group()}</span>}
                  </Show>
                  <span>
                    {countLabel(
                      connections().length,
                      connectionCountNoun(props.model.kind),
                    )}
                  </span>
                </div>
              </div>

              <h3 id={connectionsHeadingId()} class={style.sectionHeading}>
                Connections
              </h3>
              <Show
                when={connections().length > 0}
                fallback={
                  <div id={style.noConnections}>
                    <p id={style.noConnectionsTitle}>No connections</p>
                    <p id={style.noConnectionsBody}>
                      {props.model.copy.noConnectionsBody ??
                        `This ${props.model.copy.entityNoun} is not connected to any ${props.model.copy.connectionNoun}.`}
                    </p>
                  </div>
                }
              >
                <ul id={style.connectionList}>
                  <For each={connections()}>
                    {(item) => (
                      <li>
                        <Show
                          when={props.model.kind === "er"}
                          fallback={
                            <ConnectionRow
                              model={props.model}
                              nodeId={node().id}
                              item={item}
                              onActivateConnectionNode={activateConnectionNode}
                            />
                          }
                        >
                          <ErConnectionRow
                            model={props.model}
                            nodeId={node().id}
                            edge={item.edge}
                            onActivateConnectionNode={activateConnectionNode}
                          />
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>

              <button
                id={style.backButton}
                type="button"
                onClick={() => props.onClear()}
              >
                Back to overview
              </button>
            </section>
          )}
        </Show>

        <Show when={selectedEdge()}>
          {(edge) => (
            <section id={style.preview} aria-labelledby={previewHeadingId()}>
              <h3 id={previewHeadingId()} class={style.sectionHeading}>
                Preview
              </h3>
              <div id={style.previewCard}>
                <Show
                  when={edge().label}
                  fallback={<span id={style.noLabel}>No label</span>}
                >
                  {(label) => <span id={style.previewChip}>{label()}</span>}
                </Show>
                <div id={style.previewMeta}>
                  <span>{lineStyleLabel(edge(), props.model.kind)}</span>
                  <Show
                    when={props.model.kind === "er"}
                    fallback={<span>{edge().arrow ? "Arrow" : "No arrow"}</span>}
                  >
                    <Show when={cardinalitySummary(edge())}>
                      {(summary) => <span>{summary()}</span>}
                    </Show>
                  </Show>
                </div>
              </div>

              <h3 id={endpointsHeadingId()} class={style.sectionHeading}>
                Endpoints
              </h3>
              <ul id={style.endpointList}>
                <Show
                  when={props.model.kind === "er"}
                  fallback={
                    <>
                      <li>
                        <EndpointRow
                          model={props.model}
                          edge={edge()}
                          side="from"
                          onActivateNode={activateNode}
                        />
                      </li>
                      <li>
                        <EndpointRow
                          model={props.model}
                          edge={edge()}
                          side="to"
                          onActivateNode={activateNode}
                        />
                      </li>
                    </>
                  }
                >
                  <li>
                    <ErEndpointRows
                      model={props.model}
                      edge={edge()}
                      onActivateNode={activateNode}
                    />
                  </li>
                </Show>
              </ul>

              <button
                id={style.backButton}
                type="button"
                onClick={() => props.onClear()}
              >
                Back to overview
              </button>
            </section>
          )}
        </Show>
      </Show>
    </aside>
  );
}

