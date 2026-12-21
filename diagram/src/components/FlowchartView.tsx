import type { JSX } from "@solidjs/web";
import { For, Match, Show, Switch } from "solid-js";
import type {
  FlowLayout,
  FlowMetrics,
  FlowPositionedEdge,
  FlowPositionedGroup,
  FlowPositionedNode,
} from "../lib/flowchart/types";
import {
  DEFAULT_FLOW_METRICS,
  GROUP_TITLE_CHAR_WIDTH,
  GROUP_TITLE_FONT_SIZE,
} from "../lib/flowchart/metrics";
import { truncateText } from "../lib/flowchart/text";
import type { GraphSelection } from "../lib/navigation/types";
import style from "../styles/components/FlowchartView.module.css";

export interface FlowchartViewProps {
  layout: FlowLayout;
  /** Visible diagram title, also the SVG accessible name. */
  title: string;
  /** Stable per-diagram key for marker ids. */
  slug: string;
  metrics?: FlowMetrics;
  /** Shared Navigation selection; only node and edge kinds apply here. */
  selection?: GraphSelection;
}

function nodeSelected(selection: GraphSelection | undefined, id: string): boolean {
  return selection !== undefined && selection.kind === "node" && selection.id === id;
}

function edgeSelected(selection: GraphSelection | undefined, id: string): boolean {
  return selection !== undefined && selection.kind === "edge" && selection.id === id;
}

function diamondPoints(node: FlowPositionedNode): string {
  const cx: number = node.x + node.width / 2;
  const cy: number = node.y + node.height / 2;
  return `${cx},${node.y} ${node.x + node.width},${cy} ${cx},${node.y + node.height} ${node.x},${cy}`;
}

function cylinderBody(node: FlowPositionedNode, cap: number): string {
  const ry: number = Math.min(cap, node.height / 4);
  const rx: number = node.width / 2;
  const top: number = node.y + ry;
  const bottom: number = node.y + node.height - ry;
  return `M ${node.x} ${top} A ${rx} ${ry} 0 0 1 ${node.x + node.width} ${top} L ${node.x + node.width} ${bottom} A ${rx} ${ry} 0 0 1 ${node.x} ${bottom} Z`;
}

function cylinderRim(node: FlowPositionedNode, cap: number): string {
  const ry: number = Math.min(cap, node.height / 4);
  const rx: number = node.width / 2;
  const top: number = node.y + ry;
  return `M ${node.x} ${top} A ${rx} ${ry} 0 0 0 ${node.x + node.width} ${top}`;
}

function nodeTextTop(node: FlowPositionedNode, cap: number, lineHeight: number): number {
  const centerY: number =
    node.y + node.height / 2 + (node.shape === "cylinder" ? cap / 2 : 0);
  return centerY - ((node.lines.length - 1) * lineHeight) / 2;
}

function GroupFrame(props: { group: FlowPositionedGroup; metrics: FlowMetrics }): JSX.Element {
  return (
    <g id={style.group}>
      <rect
        id={style.groupFrame}
        x={props.group.x}
        y={props.group.y}
        width={props.group.width}
        height={props.group.height}
        rx={props.metrics.cornerRadius + 6}
      />
    </g>
  );
}

function GroupTitle(props: { group: FlowPositionedGroup; metrics: FlowMetrics }): JSX.Element {
  return (
    <text
      id={style.groupTitle}
      x={props.group.x + props.metrics.groupPadding}
      y={props.group.y + props.metrics.groupLabelHeight / 2}
      dominant-baseline="middle"
    >
      {truncateText(
        props.group.label,
        Math.max(0, props.group.width - props.metrics.groupPadding * 2),
        GROUP_TITLE_FONT_SIZE,
        GROUP_TITLE_CHAR_WIDTH,
      )}
    </text>
  );
}

function EdgeShape(props: {
  edge: FlowPositionedEdge;
  markerId: string;
  accentMarkerId: string;
  selected: boolean;
}): JSX.Element {
  return (
    <g
      id={style.edgeGroup}
      data-edge-id={props.edge.id}
      data-selected={props.selected ? "true" : undefined}
    >
      <path
        id={style.edge}
        class={{
          [style.edgeDotted]: props.edge.line === "dotted",
          [style.edgeSelected]: props.selected,
        }}
        d={props.edge.path}
        marker-end={
          props.edge.arrow
            ? `url(#${props.selected ? props.accentMarkerId : props.markerId})`
            : undefined
        }
      />
      {/* Wide transparent hit stroke; the visible line stays 1.5px. */}
      <path id={style.edgeHit} d={props.edge.path} />
    </g>
  );
}

function EdgeLabelShape(props: {
  edge: FlowPositionedEdge;
  metrics: FlowMetrics;
  selected: boolean;
}): JSX.Element {
  return (
    <Show when={props.edge.label}>
      {(label) => (
        <g data-edge-id={props.edge.id}>
          <rect
            id={style.edgeLabelChip}
            class={{ [style.edgeLabelChipSelected]: props.selected }}
            x={label().x}
            y={label().y}
            width={label().width}
            height={label().height}
            rx={label().height / 2}
          />
          <text id={style.edgeLabelText} text-anchor="middle">
            <For each={label().lines}>
              {(line, index) => (
                <tspan
                  x={label().x + label().width / 2}
                  y={
                    label().y +
                    props.metrics.edgeLabelPaddingY +
                    props.metrics.edgeLabelLineHeight / 2 +
                    index() * props.metrics.edgeLabelLineHeight
                  }
                  dominant-baseline="middle"
                >
                  {line}
                </tspan>
              )}
            </For>
          </text>
        </g>
      )}
    </Show>
  );
}

function NodeShape(props: {
  node: FlowPositionedNode;
  metrics: FlowMetrics;
  selected: boolean;
}): JSX.Element {
  const cx = (): number => props.node.x + props.node.width / 2;
  const textTop = (): number =>
    nodeTextTop(
      props.node,
      props.metrics.cylinderCapHeight,
      props.metrics.labelLineHeight,
    );

  return (
    <g
      id={style.node}
      data-node-id={props.node.id}
      data-selected={props.selected ? "true" : undefined}
      class={{ [style.nodeSelected]: props.selected }}
    >
      <Switch>
        <Match when={props.node.shape === "rectangle"}>
          <rect
            id={style.nodeUnderlay}
            data-underlay="true"
            x={props.node.x}
            y={props.node.y}
            width={props.node.width}
            height={props.node.height}
            rx={props.metrics.cornerRadius}
          />
          <rect
            id={style.nodeProcess}
            x={props.node.x}
            y={props.node.y}
            width={props.node.width}
            height={props.node.height}
            rx={props.metrics.cornerRadius}
          />
        </Match>
        <Match when={props.node.shape === "diamond"}>
          <polygon
            id={style.nodeUnderlay}
            data-underlay="true"
            points={diamondPoints(props.node)}
          />
          <polygon id={style.nodeDecision} points={diamondPoints(props.node)} />
        </Match>
        <Match when={props.node.shape === "cylinder"}>
          <path
            id={style.nodeUnderlay}
            data-underlay="true"
            d={cylinderBody(props.node, props.metrics.cylinderCapHeight)}
          />
          <path
            id={style.nodeDatabase}
            d={cylinderBody(props.node, props.metrics.cylinderCapHeight)}
          />
          <path
            id={style.nodeDatabaseRim}
            d={cylinderRim(props.node, props.metrics.cylinderCapHeight)}
          />
        </Match>
        <Match when={props.node.shape === "circle"}>
          {/*
            * A square rect with half-size corner radii is the circle, drawn
            * with the existing node ids so the shared module styles it.
            */}
          <rect
            id={style.nodeUnderlay}
            data-underlay="true"
            x={props.node.x}
            y={props.node.y}
            width={props.node.width}
            height={props.node.height}
            rx={props.node.width / 2}
            ry={props.node.height / 2}
          />
          <rect
            id={style.nodeProcess}
            x={props.node.x}
            y={props.node.y}
            width={props.node.width}
            height={props.node.height}
            rx={props.node.width / 2}
            ry={props.node.height / 2}
          />
        </Match>
      </Switch>
      <text id={style.nodeLabel} text-anchor="middle">
        <For each={props.node.lines}>
          {(line, index) => (
            <tspan
              x={cx()}
              y={textTop() + index() * props.metrics.labelLineHeight}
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
 * The rendered flowchart: groups behind, then edges, edge labels, and nodes.
 * Purely presentational; it has no handlers and does not intercept pointer
 * events, so the canvas owns panning and zooming.
 */
export default function FlowchartView(props: FlowchartViewProps): JSX.Element {
  const metrics = (): FlowMetrics => props.metrics ?? DEFAULT_FLOW_METRICS;
  const markerId = (): string => `flow-arrow-${props.slug}`;
  const accentMarkerId = (): string => `flow-arrow-accent-${props.slug}`;
  const titleId = (): string => `flow-title-${props.slug}`;
  const descriptionId = (): string => `flow-desc-${props.slug}`;

  return (
    <figure id={style.flowchart}>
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
        <desc id={descriptionId()}>
          {`Flowchart with ${props.layout.nodes.length} nodes and ${props.layout.edges.length} edges, rendered from Mermaid source.`}
        </desc>
        <defs>
          <marker
            id={markerId()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowHead} d="M0,0 L8,3 L0,6 Z" />
          </marker>
          <marker
            id={accentMarkerId()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowHeadAccent} d="M0,0 L8,3 L0,6 Z" />
          </marker>
        </defs>
        <g id={style.groups}>
          <For each={props.layout.groups}>
            {(group) => <GroupFrame group={group} metrics={metrics()} />}
          </For>
        </g>
        <g id={style.edges}>
          <For each={props.layout.edges}>
            {(edge) => (
              <EdgeShape
                edge={edge}
                markerId={markerId()}
                accentMarkerId={accentMarkerId()}
                selected={edgeSelected(props.selection, edge.id)}
              />
            )}
          </For>
        </g>
        <g id={style.edgeLabels}>
          <For each={props.layout.edges}>
            {(edge) => (
              <EdgeLabelShape
                edge={edge}
                metrics={metrics()}
                selected={edgeSelected(props.selection, edge.id)}
              />
            )}
          </For>
        </g>
        <g id={style.groupTitles}>
          <For each={props.layout.groups}>
            {(group) => <GroupTitle group={group} metrics={metrics()} />}
          </For>
        </g>
        <g id={style.nodes}>
          <For each={props.layout.nodes}>
            {(node) => (
              <NodeShape
                node={node}
                metrics={metrics()}
                selected={nodeSelected(props.selection, node.id)}
              />
            )}
          </For>
        </g>
      </svg>
    </figure>
  );
}
