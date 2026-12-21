import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";
import type {
  ErKey,
  ErLayout,
  ErMarker,
  ErMetrics,
  ErPositionedAttribute,
  ErPositionedBadge,
  ErPositionedEntity,
  ErPositionedLabel,
  ErPositionedRelationship,
  ErSegment,
} from "../lib/er/types";
import { DEFAULT_ER_METRICS } from "../lib/er/metrics";
import { describeErLayout } from "../lib/er/layout";
import type { GraphSelection } from "../lib/navigation/types";
import style from "../styles/components/ErView.module.css";

export interface ErViewProps {
  layout: ErLayout;
  /** Visible diagram title, also the SVG accessible name. */
  title: string;
  /** Stable per-diagram key for title and description ids. */
  slug: string;
  metrics?: ErMetrics;
  /** Shared Navigation selection; tables are nodes, relationships edges. */
  selection?: GraphSelection;
}

function entitySelected(
  selection: GraphSelection | undefined,
  id: string,
): boolean {
  return (
    selection !== undefined && selection.kind === "node" && selection.id === id
  );
}

function relationshipSelected(
  selection: GraphSelection | undefined,
  id: string,
): boolean {
  return (
    selection !== undefined && selection.kind === "edge" && selection.id === id
  );
}

function anchorSelected(
  selection: GraphSelection | undefined,
  relationshipIds: readonly string[],
): boolean {
  return (
    selection !== undefined &&
    selection.kind === "edge" &&
    relationshipIds.includes(selection.id)
  );
}

function segmentsPath(segments: readonly ErSegment[]): string {
  return segments
    .map(
      (segment: ErSegment): string =>
        `M ${segment.x1} ${segment.y1} L ${segment.x2} ${segment.y2}`,
    )
    .join(" ");
}

/**
 * Paint order (§17.16, §19.9): a selected relationship is drawn last in the
 * relationships layer so its 2px accent stroke and hit path stay above every
 * other relationship where they converge or share an exit trunk. All other
 * relationships keep their source order, and no edge selection means plain
 * source order. Returning the layout array unchanged keeps the DOM stable
 * when nothing is selected.
 */
function paintOrderedRelationships(
  relationships: readonly ErPositionedRelationship[],
  selection: GraphSelection | undefined,
): readonly ErPositionedRelationship[] {
  if (selection === undefined || selection.kind !== "edge") {
    return relationships;
  }
  const selected: ErPositionedRelationship | undefined = relationships.find(
    (relationship: ErPositionedRelationship): boolean =>
      relationship.id === selection.id,
  );
  if (selected === undefined) {
    return relationships;
  }
  return [
    ...relationships.filter(
      (relationship: ErPositionedRelationship): boolean =>
        relationship !== selected,
    ),
    selected,
  ];
}

function KeyBadge(props: {
  badge: ErPositionedBadge;
  metrics: ErMetrics;
}): JSX.Element {
  const badgeClass = (): string => {
    const key: ErKey = props.badge.key;
    return key === "PK" ? style.keyPk : key === "FK" ? style.keyFk : style.keyUk;
  };
  return (
    <g id={style.keyBadge} class={badgeClass()} data-key={props.badge.key}>
      <rect
        id={style.keyBadgeBox}
        x={props.badge.x}
        y={props.badge.y}
        width={props.badge.width}
        height={props.badge.height}
        rx={props.metrics.keyRadius}
      />
      <text
        id={style.keyBadgeText}
        x={props.badge.x + props.badge.width / 2}
        y={props.badge.y + props.badge.height / 2}
        text-anchor="middle"
        dominant-baseline="middle"
      >
        {props.badge.key}
      </text>
    </g>
  );
}

function AttributeRow(props: {
  attribute: ErPositionedAttribute;
  metrics: ErMetrics;
}): JSX.Element {
  const paddingY = (): number =>
    Math.max(
      0,
      (props.metrics.attributeRowHeight - props.metrics.attributeLineHeight) / 2,
    );
  const firstBaseline = (): number =>
    props.attribute.y +
    paddingY() +
    props.metrics.attributeLineHeight / 2;
  const titleLines = (): number =>
    props.attribute.typeInline
      ? 1
      : props.attribute.nameLines.length + props.attribute.typeLines.length;
  const commentBaseline = (index: number): number =>
    props.attribute.y +
    paddingY() +
    titleLines() * props.metrics.attributeLineHeight +
    props.metrics.commentGap +
    props.metrics.attributeLineHeight / 2 +
    index * props.metrics.attributeLineHeight;

  return (
    <g
      id={style.attributeRow}
      data-field={props.attribute.name}
      data-anchors={props.attribute.anchorCount}
    >
      <text id={style.attributeName}>
        <For each={props.attribute.nameLines}>
          {(line, index) => (
            <tspan
              x={props.attribute.x}
              y={firstBaseline() + index() * props.metrics.attributeLineHeight}
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
      <text id={style.attributeType}>
        <For each={props.attribute.typeLines}>
          {(line, index) => (
            <tspan
              x={props.attribute.typeX}
              y={
                firstBaseline() +
                (props.attribute.typeInline
                  ? 0
                  : props.attribute.nameLines.length + index()) *
                  props.metrics.attributeLineHeight
              }
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
      <text id={style.attributeComment}>
        <For each={props.attribute.commentLines}>
          {(line, index) => (
            <tspan
              x={props.attribute.x}
              y={commentBaseline(index())}
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
      <For each={props.attribute.badges}>
        {(badge) => <KeyBadge badge={badge} metrics={props.metrics} />}
      </For>
    </g>
  );
}

function EntityCard(props: {
  entity: ErPositionedEntity;
  metrics: ErMetrics;
  selected: boolean;
}): JSX.Element {
  const headerBaseline = (index: number): number =>
    props.entity.y +
    props.entity.headerHeight / 2 -
    ((props.entity.nameLines.length - 1) * props.metrics.headerLineHeight) / 2 +
    index * props.metrics.headerLineHeight;

  return (
    <g
      id={style.entity}
      data-entity={props.entity.id}
      data-node-id={props.entity.id}
      data-selected={props.selected ? "true" : undefined}
      class={{ [style.entitySelected]: props.selected }}
    >
      <rect
        id={style.entityUnderlay}
        data-underlay="true"
        x={props.entity.x}
        y={props.entity.y}
        width={props.entity.width}
        height={props.entity.height}
        rx={props.metrics.cardRadius}
      />
      <rect
        id={style.entitySurface}
        x={props.entity.x}
        y={props.entity.y}
        width={props.entity.width}
        height={props.entity.height}
        rx={props.metrics.cardRadius}
      />
      <text id={style.entityName}>
        <For each={props.entity.nameLines}>
          {(line, index) => (
            <tspan
              x={props.entity.x + props.metrics.cardPaddingX}
              y={headerBaseline(index())}
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
      <Show when={props.entity.attributes.length > 0}>
        <line
          id={style.entityDivider}
          x1={props.entity.x}
          y1={props.entity.y + props.entity.headerHeight}
          x2={props.entity.x + props.entity.width}
          y2={props.entity.y + props.entity.headerHeight}
        />
      </Show>
      <For each={props.entity.attributes}>
        {(attribute) => (
          <AttributeRow attribute={attribute} metrics={props.metrics} />
        )}
      </For>
    </g>
  );
}

function RelationshipShape(props: {
  relationship: ErPositionedRelationship;
  selected: boolean;
}): JSX.Element {
  return (
    <g
      id={style.relationshipGroup}
      data-edge-id={props.relationship.id}
      data-selected={props.selected ? "true" : undefined}
    >
      <path
        id={style.relationship}
        class={{
          [style.relationshipDashed]:
            props.relationship.lineStyle === "non-identifying",
          [style.relationshipSelected]: props.selected,
        }}
        d={props.relationship.path}
      />
      <path id={style.relationshipHit} d={props.relationship.path} />
    </g>
  );
}

function MarkerShape(props: {
  marker: ErMarker;
  field: string;
  role: string;
  selected: boolean;
}): JSX.Element {
  return (
    <g
      id={style.marker}
      data-kind={props.marker.kind}
      data-field={props.field}
      data-role={props.role}
      data-selected={props.selected ? "true" : undefined}
      class={{ [style.markerSelected]: props.selected }}
    >
      <Show when={props.marker.circle}>
        {(circle) => (
          <circle
            id={style.markerCircle}
            cx={circle().cx}
            cy={circle().cy}
            r={circle().r}
          />
        )}
      </Show>
      <path id={style.markerLines} d={segmentsPath(props.marker.segments)} />
    </g>
  );
}

function LabelChip(props: {
  label: ErPositionedLabel;
  edgeId: string;
  metrics: ErMetrics;
  selected: boolean;
}): JSX.Element {
  return (
    <g id={style.relationshipLabel} data-edge-id={props.edgeId}>
      <rect
        id={style.labelChip}
        class={{ [style.labelChipSelected]: props.selected }}
        x={props.label.x}
        y={props.label.y}
        width={props.label.width}
        height={props.label.height}
        rx={props.label.height / 2}
      />
      <text id={style.labelText} text-anchor="middle">
        <For each={props.label.lines}>
          {(line, index) => (
            <tspan
              x={props.label.x + props.label.width / 2}
              y={
                props.label.y +
                props.metrics.labelPaddingY +
                props.metrics.labelLineHeight / 2 +
                index() * props.metrics.labelLineHeight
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
 * The rendered ER diagram: relationship paths, then cardinality markers, then
 * relationship labels, then entity cards. Purely presentational; it has no
 * handlers and does not intercept pointer events.
 */
export default function ErView(props: ErViewProps): JSX.Element {
  const titleId = (): string => `er-title-${props.slug}`;
  const descriptionId = (): string => `er-desc-${props.slug}`;
  const orderedRelationships = createMemo<readonly ErPositionedRelationship[]>(
    () => paintOrderedRelationships(props.layout.relationships, props.selection),
  );

  return (
    <figure id={style.er}>
      <svg
        id={style.svg}
        xmlns="http://www.w3.org/2000/svg"
        width={props.layout.bounds.width}
        height={props.layout.bounds.height}
        viewBox={`${props.layout.bounds.minX} ${props.layout.bounds.minY} ${props.layout.bounds.width} ${props.layout.bounds.height}`}
        role="img"
        aria-labelledby={titleId()}
        aria-describedby={descriptionId()}
      >
        <title id={titleId()}>{props.title}</title>
        <desc id={descriptionId()}>{describeErLayout(props.layout, props.title)}</desc>
        <g id={style.relationships}>
          <For each={orderedRelationships()}>
            {(relationship) => (
              <RelationshipShape
                relationship={relationship}
                selected={relationshipSelected(
                  props.selection,
                  relationship.id,
                )}
              />
            )}
          </For>
        </g>
        <g id={style.markers}>
          <For each={props.layout.fieldAnchors}>
            {(anchor) => (
              <MarkerShape
                marker={anchor.marker}
                field={anchor.display}
                role={anchor.role}
                selected={anchorSelected(
                  props.selection,
                  anchor.relationshipIds,
                )}
              />
            )}
          </For>
        </g>
        <g id={style.relationshipLabels}>
          <For each={props.layout.relationships}>
            {(relationship) => (
              <Show when={relationship.label}>
                {(label) => (
                  <LabelChip
                    label={label()}
                    edgeId={relationship.id}
                    metrics={props.metrics ?? DEFAULT_ER_METRICS}
                    selected={relationshipSelected(
                      props.selection,
                      relationship.id,
                    )}
                  />
                )}
              </Show>
            )}
          </For>
        </g>
        <g id={style.entities}>
          <For each={props.layout.entities}>
            {(entity) => (
              <EntityCard
                entity={entity}
                metrics={props.metrics ?? DEFAULT_ER_METRICS}
                selected={entitySelected(props.selection, entity.id)}
              />
            )}
          </For>
        </g>
      </svg>
    </figure>
  );
}
