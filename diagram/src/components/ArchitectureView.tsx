import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import ArchitectureIcon from "./ArchitectureIcon";
import { DEFAULT_ARCHITECTURE_METRICS } from "../lib/architecture/metrics";
import { isArchitectureEmpty } from "../lib/architecture/layout";
import { truncateArchitectureText } from "../lib/architecture/text";
import type {
  ArchitectureLayout,
  ArchitectureMetrics,
  ArchitecturePositionedEdge,
  ArchitecturePositionedGroup,
  ArchitecturePositionedJunction,
  ArchitecturePositionedService,
} from "../lib/architecture/types";
import type { GraphSelection } from "../lib/navigation/types";
import style from "../styles/components/ArchitectureView.module.css";

export interface ArchitectureViewProps {
  layout: ArchitectureLayout;
  /** Visible diagram title, also the SVG accessible name. */
  title: string;
  /** Stable per-diagram key for marker ids. */
  slug: string;
  metrics?: ArchitectureMetrics;
  /** Shared Navigation selection; services/junctions are nodes, edges edges. */
  selection?: GraphSelection;
}

function nodeSelected(
  selection: GraphSelection | undefined,
  id: string,
): boolean {
  return (
    selection !== undefined && selection.kind === "node" && selection.id === id
  );
}

function edgeSelected(
  selection: GraphSelection | undefined,
  id: string,
): boolean {
  return (
    selection !== undefined && selection.kind === "edge" && selection.id === id
  );
}

function GroupFrame(props: {
  group: ArchitecturePositionedGroup;
  metrics: ArchitectureMetrics;
}): JSX.Element {
  return (
    <g id={style.group} role="group" aria-label={props.group.title}>
      <rect
        id={style.groupFrame}
        x={props.group.x}
        y={props.group.y}
        width={props.group.width}
        height={props.group.height}
        rx={props.metrics.groupCornerRadius}
      />
    </g>
  );
}

function GroupTitle(props: {
  group: ArchitecturePositionedGroup;
  metrics: ArchitectureMetrics;
}): JSX.Element {
  const hasIcon = (): boolean => props.group.icon !== null;
  const iconSpace = (): number =>
    hasIcon() ? props.metrics.iconSize + props.metrics.iconGap : 0;
  const textX = (): number => props.group.x + props.metrics.groupPadding + iconSpace();
  const maxTextWidth = (): number =>
    Math.max(
      0,
      props.group.width - props.metrics.groupPadding * 2 - iconSpace(),
    );

  return (
    <g id={style.groupTitle} aria-hidden="true">
      <Show when={props.group.icon}>
        {(icon) => (
          <ArchitectureIcon
            icon={icon()}
            x={props.group.x + props.metrics.groupPadding}
            y={
              props.group.y +
              (props.metrics.groupTitleHeight - props.metrics.iconSize) / 2
            }
            size={props.metrics.iconSize}
          />
        )}
      </Show>
      <text
        id={style.groupTitleText}
        x={textX()}
        y={props.group.y + props.metrics.groupTitleHeight / 2}
        dominant-baseline="middle"
      >
        {truncateArchitectureText(
          props.group.title,
          maxTextWidth(),
          props.metrics.groupTitleFontSize,
          props.metrics.groupTitleCharWidth,
        )}
      </text>
    </g>
  );
}

function ServiceCard(props: {
  service: ArchitecturePositionedService;
  metrics: ArchitectureMetrics;
  selected: boolean;
}): JSX.Element {
  const hasIcon = (): boolean => props.service.icon !== null;
  const iconSpace = (): number =>
    hasIcon() ? props.metrics.iconSize + props.metrics.iconGap : 0;
  const textX = (): number =>
    props.service.x + props.metrics.servicePaddingX + iconSpace();
  const centerY = (): number => props.service.y + props.service.height / 2;
  const firstLineY = (): number =>
    centerY() -
    ((props.service.lines.length - 1) * props.metrics.serviceLineHeight) / 2;

  return (
    <g
      id={style.service}
      data-node-id={props.service.id}
      data-selected={props.selected ? "true" : undefined}
      class={{ [style.serviceSelected]: props.selected }}
    >
      <rect
        id={style.serviceUnderlay}
        data-underlay="true"
        aria-hidden="true"
        x={props.service.x}
        y={props.service.y}
        width={props.service.width}
        height={props.service.height}
        rx={props.metrics.cornerRadius}
      />
      <rect
        id={style.serviceCard}
        aria-hidden="true"
        x={props.service.x}
        y={props.service.y}
        width={props.service.width}
        height={props.service.height}
        rx={props.metrics.cornerRadius}
      />
      <Show when={props.service.icon}>
        {(icon) => (
          <ArchitectureIcon
            icon={icon()}
            x={props.service.x + props.metrics.servicePaddingX}
            y={centerY() - props.metrics.iconSize / 2}
            size={props.metrics.iconSize}
          />
        )}
      </Show>
      <text id={style.serviceLabel}>
        <For each={props.service.lines}>
          {(line, index) => (
            <tspan
              x={textX()}
              y={firstLineY() + index() * props.metrics.serviceLineHeight}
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

function JunctionDot(props: {
  junction: ArchitecturePositionedJunction;
  selected: boolean;
}): JSX.Element {
  const cx = (): number => props.junction.x + props.junction.width / 2;
  const cy = (): number => props.junction.y + props.junction.height / 2;
  const hitRadius = (): number =>
    Math.max(22, props.junction.width / 2 + 8);

  return (
    <g
      id={style.junctionGroup}
      data-node-id={props.junction.id}
      data-selected={props.selected ? "true" : undefined}
      class={{ [style.junctionSelected]: props.selected }}
    >
      <circle
        id={style.junction}
        aria-hidden="true"
        cx={cx()}
        cy={cy()}
        r={props.junction.width / 2}
      />
      <circle
        id={style.junctionHit}
        aria-hidden="true"
        cx={cx()}
        cy={cy()}
        r={hitRadius()}
      />
    </g>
  );
}

function EdgePath(props: {
  edge: ArchitecturePositionedEdge;
  markerStartId: string;
  markerEndId: string;
  accentMarkerStartId: string;
  accentMarkerEndId: string;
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
        class={{ [style.edgeSelected]: props.selected }}
        aria-hidden="true"
        d={props.edge.path}
        marker-start={
          props.edge.startArrow
            ? `url(#${props.selected ? props.accentMarkerStartId : props.markerStartId})`
            : undefined
        }
        marker-end={
          props.edge.endArrow
            ? `url(#${props.selected ? props.accentMarkerEndId : props.markerEndId})`
            : undefined
        }
      />
      <path id={style.edgeHit} aria-hidden="true" d={props.edge.path} />
    </g>
  );
}

/**
 * The rendered architecture diagram: group frames, then edges, group titles,
 * service cards, and junctions. It has no handlers of its own; selectable
 * shapes carry data ids and wide hit strokes so the reader canvas can resolve a
 * press target, while the canvas still owns panning and zooming.
 */
export default function ArchitectureView(
  props: ArchitectureViewProps,
): JSX.Element {
  const metrics = (): ArchitectureMetrics =>
    props.metrics ?? DEFAULT_ARCHITECTURE_METRICS;
  const titleId = (): string => `architecture-title-${props.slug}`;
  const descriptionId = (): string => `architecture-desc-${props.slug}`;
  const markerStartId = (): string => `architecture-arrow-start-${props.slug}`;
  const markerEndId = (): string => `architecture-arrow-end-${props.slug}`;
  const accentMarkerStartId = (): string =>
    `architecture-arrow-start-accent-${props.slug}`;
  const accentMarkerEndId = (): string =>
    `architecture-arrow-end-accent-${props.slug}`;
  const isEmpty = (): boolean => isArchitectureEmpty(props.layout);

  return (
    <figure id={style.architecture}>
      <svg
        id={style.svg}
        xmlns="http://www.w3.org/2000/svg"
        width={props.layout.width}
        height={props.layout.height}
        viewBox={`0 0 ${props.layout.width} ${props.layout.height}`}
        role="img"
        aria-labelledby={titleId()}
        aria-describedby={descriptionId()}
        data-empty={isEmpty() ? "true" : undefined}
      >
        <title id={titleId()}>{props.title}</title>
        <desc id={descriptionId()}>
          {`Architecture diagram with ${props.layout.groups.length} groups, ${props.layout.services.length} services, and ${props.layout.edges.length} connections, rendered from Mermaid source.`}
        </desc>
        <defs>
          <marker
            id={markerEndId()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowEnd} d="M0,0 L8,3 L0,6 Z" />
          </marker>
          <marker
            id={markerStartId()}
            viewBox="0 0 8 6"
            refX="0"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowStart} d="M8,0 L0,3 L8,6 Z" />
          </marker>
          <marker
            id={accentMarkerEndId()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowEndAccent} d="M0,0 L8,3 L0,6 Z" />
          </marker>
          <marker
            id={accentMarkerStartId()}
            viewBox="0 0 8 6"
            refX="0"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowStartAccent} d="M8,0 L0,3 L8,6 Z" />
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
              <EdgePath
                edge={edge}
                markerStartId={markerStartId()}
                markerEndId={markerEndId()}
                accentMarkerStartId={accentMarkerStartId()}
                accentMarkerEndId={accentMarkerEndId()}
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
        <g id={style.services}>
          <For each={props.layout.services}>
            {(service) => (
              <ServiceCard
                service={service}
                metrics={metrics()}
                selected={nodeSelected(props.selection, service.id)}
              />
            )}
          </For>
        </g>
        <g id={style.junctions}>
          <For each={props.layout.junctions}>
            {(junction) => (
              <JunctionDot
                junction={junction}
                selected={nodeSelected(props.selection, junction.id)}
              />
            )}
          </For>
        </g>
      </svg>
    </figure>
  );
}
