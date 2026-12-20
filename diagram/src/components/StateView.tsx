import type { JSX } from "@solidjs/web";
import { For, Match, Show, Switch } from "solid-js";
import type {
  StateLayout,
  StatePositionedLabel,
  StatePositionedMarker,
  StatePositionedNode,
  StatePositionedNote,
  StatePositionedTransition,
} from "../lib/state/layout";
import type { StateMetrics } from "../lib/state/metrics";
import { DEFAULT_STATE_METRICS } from "../lib/state/metrics";
import style from "../styles/components/StateView.module.css";

export interface StateViewProps {
  layout: StateLayout;
  /** Visible diagram title, also the SVG accessible name. */
  title: string;
  /** Stable per-diagram key for marker and title ids. */
  slug: string;
  metrics?: StateMetrics;
}

function diamondPoints(state: StatePositionedNode): string {
  const cx: number = state.x + state.width / 2;
  const cy: number = state.y + state.height / 2;
  return `${cx},${state.y} ${state.x + state.width},${cy} ${cx},${state.y + state.height} ${state.x},${cy}`;
}

function cardRadius(state: StatePositionedNode): number {
  if (state.kind === "composite") {
    return 16;
  }
  if (state.kind === "fork" || state.kind === "join") {
    return state.height / 2;
  }
  return 10;
}

function labelCenterY(state: StatePositionedNode): number {
  // A composite keeps its title in a top band; everything else centres.
  return state.kind === "composite"
    ? state.y + 14
    : state.y + state.height / 2;
}

function StateLabel(props: {
  state: StatePositionedNode;
  metrics: StateMetrics;
}): JSX.Element {
  return (
    <text
      id={style.stateLabel}
      class={{
        [style.compositeTitle]: props.state.kind === "composite",
        [style.pseudoLabel]:
          props.state.kind === "fork" || props.state.kind === "join",
      }}
      text-anchor="middle"
    >
      <For each={props.state.lines}>
        {(line, index) => (
          <tspan
            x={props.state.x + props.state.width / 2}
            y={
              labelCenterY(props.state) -
              ((props.state.lines.length - 1) *
                props.metrics.flow.labelLineHeight) /
                2 +
              index() * props.metrics.flow.labelLineHeight
            }
            dominant-baseline="middle"
          >
            {line}
          </tspan>
        )}
      </For>
    </text>
  );
}

function StateShape(props: {
  state: StatePositionedNode;
  metrics: StateMetrics;
}): JSX.Element {
  return (
    <g id={style.state}>
      <Switch>
        <Match when={props.state.kind === "choice"}>
          <polygon
            id={style.stateUnderlay}
            data-underlay="true"
            points={diamondPoints(props.state)}
          />
          <polygon id={style.stateChoice} points={diamondPoints(props.state)} />
        </Match>
        <Match when={props.state.kind !== "choice"}>
          <rect
            id={style.stateUnderlay}
            data-underlay="true"
            x={props.state.x}
            y={props.state.y}
            width={props.state.width}
            height={props.state.height}
            rx={cardRadius(props.state)}
          />
          <rect
            id={style.stateCard}
            class={{
              [style.composite]: props.state.kind === "composite",
              [style.pseudo]:
                props.state.kind === "fork" || props.state.kind === "join",
            }}
            x={props.state.x}
            y={props.state.y}
            width={props.state.width}
            height={props.state.height}
            rx={cardRadius(props.state)}
          />
        </Match>
      </Switch>
      <StateLabel state={props.state} metrics={props.metrics} />
    </g>
  );
}

function MarkerShape(props: { marker: StatePositionedMarker }): JSX.Element {
  const cx = (): number => props.marker.x + props.marker.width / 2;
  const cy = (): number => props.marker.y + props.marker.height / 2;
  const radius = (): number =>
    Math.max(0, Math.min(props.marker.width, props.marker.height) / 2 - 1);

  return (
    <g id={style.marker} aria-hidden="true">
      <Switch>
        <Match when={props.marker.kind === "start"}>
          <circle id={style.markerInitial} cx={cx()} cy={cy()} r={radius()} />
        </Match>
        <Match when={props.marker.kind === "end"}>
          <circle id={style.markerFinalRing} cx={cx()} cy={cy()} r={radius()} />
          <circle
            id={style.markerFinalInner}
            cx={cx()}
            cy={cy()}
            r={Math.max(0, radius() - 4)}
          />
        </Match>
      </Switch>
    </g>
  );
}

function TransitionShape(props: {
  transition: StatePositionedTransition;
  markerId: string;
}): JSX.Element {
  return (
    <path
      id={style.edge}
      d={props.transition.path}
      marker-end={`url(#${props.markerId})`}
    />
  );
}

function TransitionLabel(props: {
  label: StatePositionedLabel;
  metrics: StateMetrics;
}): JSX.Element {
  return (
    <g id={style.edgeLabel}>
      <rect
        id={style.edgeLabelChip}
        x={props.label.x}
        y={props.label.y}
        width={props.label.width}
        height={props.label.height}
        rx={props.label.height / 2}
      />
      <text id={style.edgeLabelText} text-anchor="middle">
        <For each={props.label.lines}>
          {(line, index) => (
            <tspan
              x={props.label.x + props.label.width / 2}
              y={
                props.label.y +
                props.metrics.flow.edgeLabelPaddingY +
                props.metrics.flow.edgeLabelLineHeight / 2 +
                index() * props.metrics.flow.edgeLabelLineHeight
              }
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
    </g>
  );
}

function NoteShape(props: {
  note: StatePositionedNote;
  metrics: StateMetrics;
}): JSX.Element {
  return (
    <g id={style.note} data-target={props.note.targetId}>
      <rect
        id={style.noteUnderlay}
        data-underlay="true"
        x={props.note.x}
        y={props.note.y}
        width={props.note.width}
        height={props.note.height}
        rx={10}
      />
      <rect
        id={style.noteCard}
        x={props.note.x}
        y={props.note.y}
        width={props.note.width}
        height={props.note.height}
        rx={10}
      />
      <text id={style.noteText}>
        <For each={props.note.lines}>
          {(line, index) => (
            <tspan
              x={props.note.x + props.metrics.notePaddingX}
              y={
                props.note.y +
                props.metrics.notePaddingY +
                props.metrics.noteLineHeight / 2 +
                index() * props.metrics.noteLineHeight
              }
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
    </g>
  );
}

/**
 * The rendered state diagram: edges, then edge labels, notes, states and
 * markers. Purely presentational; it has no handlers and does not intercept
 * pointer events, so the canvas keeps panning and zooming.
 */
export default function StateView(props: StateViewProps): JSX.Element {
  const metrics = (): StateMetrics => props.metrics ?? DEFAULT_STATE_METRICS;
  const markerId = (): string => `state-arrow-${props.slug}`;
  const titleId = (): string => `state-title-${props.slug}`;
  const descriptionId = (): string => `state-desc-${props.slug}`;

  const stateLabel = (id: string): string => {
    const state = props.layout.states.find(
      (candidate: StatePositionedNode): boolean => candidate.id === id,
    );
    return state === undefined ? id : state.lines.join(" ");
  };

  const description = (): string => {
    const starts: readonly string[] = props.layout.transitions
      .filter(
        (transition: StatePositionedTransition): boolean =>
          transition.from.kind === "start",
      )
      .map((transition: StatePositionedTransition): string =>
        transition.to.kind === "state" ? stateLabel(transition.to.id) : "",
      )
      .filter((label: string): boolean => label !== "");
    const ends: readonly string[] = props.layout.transitions
      .filter(
        (transition: StatePositionedTransition): boolean =>
          transition.to.kind === "end",
      )
      .map((transition: StatePositionedTransition): string =>
        transition.from.kind === "state" ? stateLabel(transition.from.id) : "",
      )
      .filter((label: string): boolean => label !== "");
    const parts: string[] = [
      `State diagram with ${props.layout.states.length} states, ${props.layout.transitions.length} transitions and ${props.layout.notes.length} notes, rendered from Mermaid source.`,
    ];
    if (starts.length > 0) {
      parts.push(`Starts at ${starts.join(", ")}.`);
    }
    if (ends.length > 0) {
      parts.push(`Ends at ${ends.join(", ")}.`);
    }
    return parts.join(" ");
  };

  return (
    <figure id={style.stateView}>
      <svg
        id={style.svg}
        xmlns="http://www.w3.org/2000/svg"
        width={props.layout.width}
        height={props.layout.height}
        viewBox={`0 0 ${props.layout.width} ${props.layout.height}`}
        role="img"
        aria-labelledby={titleId()}
        aria-describedby={descriptionId()}
      >
        <title id={titleId()}>{props.title}</title>
        <desc id={descriptionId()}>{description()}</desc>
        <defs>
          <marker
            id={markerId()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().flow.arrowLength}
            markerHeight={metrics().flow.arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowHead} d="M0,0 L8,3 L0,6 Z" />
          </marker>
        </defs>
        <g id={style.edges}>
          <For each={props.layout.transitions}>
            {(transition) => (
              <TransitionShape
                transition={transition}
                markerId={markerId()}
              />
            )}
          </For>
        </g>
        <g id={style.edgeLabels}>
          <For each={props.layout.transitions}>
            {(transition) => (
              <Show when={transition.label}>
                {(label) => (
                  <TransitionLabel label={label()} metrics={metrics()} />
                )}
              </Show>
            )}
          </For>
        </g>
        <g id={style.notes}>
          <For each={props.layout.notes}>
            {(note) => <NoteShape note={note} metrics={metrics()} />}
          </For>
        </g>
        <g id={style.states}>
          <For each={props.layout.states}>
            {(state) => <StateShape state={state} metrics={metrics()} />}
          </For>
        </g>
        <g id={style.markers} aria-hidden="true">
          <For each={props.layout.markers}>
            {(marker) => <MarkerShape marker={marker} />}
          </For>
        </g>
      </svg>
    </figure>
  );
}
