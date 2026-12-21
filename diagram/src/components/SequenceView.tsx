import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { DEFAULT_SEQUENCE_METRICS } from "../lib/sequence/metrics";
import type {
  SequenceLayout,
  SequenceMetrics,
  SequencePositionedBlock,
  SequencePositionedDivider,
  SequencePositionedMessage,
  SequencePositionedNote,
  SequencePositionedParticipant,
} from "../lib/sequence/types";
import type { GraphSelection } from "../lib/navigation/types";
import style from "../styles/components/SequenceView.module.css";

export interface SequenceViewProps {
  layout: SequenceLayout;
  /** Visible diagram title, also the SVG accessible name. */
  title: string;
  /** Stable per-diagram key for marker ids. */
  slug: string;
  metrics?: SequenceMetrics;
  /** Shared Navigation selection; participants are nodes, messages edges. */
  selection?: GraphSelection;
}

function nodeSelected(
  selection: GraphSelection | undefined,
  id: string,
): boolean {
  return selection !== undefined && selection.kind === "node" && selection.id === id;
}

function edgeSelected(
  selection: GraphSelection | undefined,
  id: string,
): boolean {
  return selection !== undefined && selection.kind === "edge" && selection.id === id;
}

/** Screen-space inset of the pinned participant row, in CSS pixels. */
const STICKY_INSET: number = 8;
/** Screen-space gap between the participant row, alt stack, and nested units. */
const STICKY_GAP: number = 8;
const MIN_SCALE: number = 0.0001;

function safeNumber(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export interface SequenceStickyGeometryInput {
  readonly scrollTop: number;
  readonly viewportHeight: number;
  /** Canvas zoom: one diagram unit becomes `scale` CSS pixels. */
  readonly scale: number;
  /** Natural y of the participant header row in diagram units. */
  readonly naturalHeaderTop: number;
  /** Tallest participant header, in diagram units. */
  readonly headerHeight: number;
  readonly inset?: number;
  readonly gap?: number;
}

export interface SequenceStickyGeometry {
  /** Scroll position and viewport edges in diagram units. */
  readonly visibleTop: number;
  readonly visibleBottom: number;
  /** Clamped y of the participant row, in diagram units. */
  readonly participantTop: number;
  /** Translation applied to the participant row. */
  readonly participantOffset: number;
  /** Bottom of the participant row plus gap: the alt stack anchor. */
  readonly anchor: number;
}

/**
 * Participant pinning and the alt anchor for one scroll position. Pure so the
 * SSR/test default (scrollTop 0) and the browser math share one definition.
 */
export function stickyGeometry(
  input: SequenceStickyGeometryInput,
): SequenceStickyGeometry {
  const rawScale: number = safeNumber(input.scale, 1);
  const scale: number = Math.max(MIN_SCALE, rawScale > 0 ? rawScale : 1);
  const scrollTop: number = Math.max(0, safeNumber(input.scrollTop, 0));
  const viewportHeight: number = Math.max(
    0,
    safeNumber(input.viewportHeight, 0),
  );
  const naturalTop: number = safeNumber(input.naturalHeaderTop, 0);
  const headerHeight: number = Math.max(
    0,
    safeNumber(input.headerHeight, 0),
  );
  const inset: number = (input.inset ?? STICKY_INSET) / scale;
  const gap: number = (input.gap ?? STICKY_GAP) / scale;
  const visibleTop: number = scrollTop / scale;
  const visibleBottom: number = (scrollTop + viewportHeight) / scale;
  // At the top of the scroll the row is already in view: never translate it.
  const participantTop: number =
    scrollTop <= 0 ? naturalTop : Math.max(naturalTop, visibleTop + inset);
  return {
    visibleTop,
    visibleBottom,
    participantTop,
    participantOffset: participantTop - naturalTop,
    anchor: participantTop + headerHeight + gap,
  };
}

export interface SequenceStickyAltUnit {
  readonly blockId: string;
  readonly depth: number;
  /** Top of the pinned alt header band, already clamped to the block. */
  readonly y: number;
  /** Alt header plus the active else row. */
  readonly height: number;
  readonly headerHeight: number;
  /** The current else branch, or null before the first divider is reached. */
  readonly divider: SequencePositionedDivider | null;
  readonly dividerY: number | null;
  readonly dividerHeight: number;
}

export interface SequenceStickyAltInput {
  readonly blocks: readonly SequencePositionedBlock[];
  /** The participant row bottom plus gap, in diagram units. */
  readonly anchor: number;
  readonly gap: number;
  readonly scrollTop: number;
  readonly metrics: SequenceMetrics;
}

/**
 * The pinned alt/else stack for one scroll position. An alt is active while
 * the anchor sits inside its vertical extent, so nested blocks stack
 * outer-to-inner and a block leaves once its range is exhausted. Each unit is
 * clamped to its block's bottom, which makes it slide out with the range.
 */
export function stickyAltStack(
  input: SequenceStickyAltInput,
): readonly SequenceStickyAltUnit[] {
  if (input.scrollTop <= 0) {
    return [];
  }
  const anchor: number = safeNumber(input.anchor, 0);
  const gap: number = Math.max(0, safeNumber(input.gap, 0));
  const active: readonly SequencePositionedBlock[] = input.blocks
    .filter(
      (block: SequencePositionedBlock): boolean =>
        block.kind === "alt" &&
        block.y <= anchor &&
        block.y + block.height > anchor,
    )
    .slice()
    .sort(
      (a: SequencePositionedBlock, b: SequencePositionedBlock): number =>
        a.depth - b.depth ||
        a.y - b.y ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );

  const units: SequenceStickyAltUnit[] = [];
  let stackTop: number = anchor;
  for (const block of active) {
    let divider: SequencePositionedDivider | null = null;
    for (const candidate of block.dividers) {
      if (candidate.y > anchor) {
        break;
      }
      divider = candidate;
    }
    const dividerHeight: number =
      divider === null
        ? 0
        : Math.max(
            24,
            divider.lines.length * input.metrics.blockLabelLineHeight + 14,
          );
    const headerHeight: number = Math.max(0, block.headerHeight);
    const height: number = headerHeight + dividerHeight;
    const y: number = Math.max(
      block.y,
      Math.min(stackTop, block.y + block.height - height),
    );
    if (y + height <= anchor) {
      continue;
    }
    units.push({
      blockId: block.id,
      depth: block.depth,
      y,
      height,
      headerHeight,
      divider,
      dividerY: divider === null ? null : y + headerHeight,
      dividerHeight,
    });
    stackTop = y + height + gap;
  }
  return units;
}

/**
 * Canvas zoom of the rendered SVG. The bounding rect is exact in a browser;
 * the scaler transform is the fallback for environments that report no rect
 * (jsdom tests, SSR snapshots).
 */
function readScale(svg: SVGSVGElement, layoutWidth: number): number {
  const rect: DOMRect = svg.getBoundingClientRect();
  if (rect.width > 0 && layoutWidth > 0) {
    return rect.width / layoutWidth;
  }
  let element: HTMLElement | null = svg.parentElement;
  while (element !== null) {
    const transform: string = element.style?.transform ?? "";
    const match: RegExpMatchArray | null = transform.match(/scale\(([^)]+)\)/);
    if (match !== null) {
      const value: number = Number.parseFloat(match[1]);
      if (Number.isFinite(value) && value > 0) {
        return value;
      }
    }
    element = element.parentElement;
  }
  return 1;
}

function capitalized(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
}

function plural(count: number, singular: string, pluralWord: string): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

/**
 * Summary for the SVG `<desc>`: counts plus the block tags, which read as
 * "Alt: <label>" so a screen reader gets the structure without walking
 * hundreds of SVG nodes. The source view carries the full text alternative.
 */
function describe(layout: SequenceLayout): string {
  const blockLabels: readonly string[] = layout.blocks.map(
    (block: SequencePositionedBlock): string =>
      `${capitalized(block.kind)}: ${block.label === "" ? "unlabelled" : block.label}`,
  );
  const shown: readonly string[] = blockLabels.slice(0, 6);
  const remaining: number = blockLabels.length - shown.length;
  const base: string = `Sequence diagram with ${plural(layout.participants.length, "participant", "participants")}, ${plural(layout.messages.length, "message", "messages")}, ${plural(layout.notes.length, "note", "notes")}, and ${plural(layout.blocks.length, "block", "blocks")}, rendered from Mermaid source.`;
  if (shown.length === 0) {
    return base;
  }
  return `${base} Blocks: ${shown.join("; ")}${remaining > 0 ? `; and ${remaining} more` : ""}.`;
}

function ParticipantHeader(props: {
  participant: SequencePositionedParticipant;
  metrics: SequenceMetrics;
  selected: boolean;
}): JSX.Element {
  return (
    <g
      id={style.participant}
      data-node-id={props.participant.id}
      data-selected={props.selected ? "true" : undefined}
      class={{ [style.participantSelected]: props.selected }}
    >
      {/* Opaque backing: messages and notes scrolling behind must not show through. */}
      <rect
        id={style.participantUnderlay}
        x={props.participant.x - props.participant.width / 2}
        y={props.participant.y}
        width={props.participant.width}
        height={props.participant.height}
        rx={props.metrics.headerRadius}
      />
      <rect
        id={style.participantBox}
        x={props.participant.x - props.participant.width / 2}
        y={props.participant.y}
        width={props.participant.width}
        height={props.participant.height}
        rx={props.metrics.headerRadius}
      />
      <Show when={props.participant.kind === "actor"}>
        <g id={style.actorGlyph} aria-hidden="true">
          <circle
            id={style.actorHead}
            cx={props.participant.x}
            cy={props.participant.glyphY - 4}
            r={3.5}
          />
          <path
            id={style.actorBody}
            d={`M ${props.participant.x - 7} ${props.participant.glyphY + 8} Q ${props.participant.x} ${props.participant.glyphY - 1} ${props.participant.x + 7} ${props.participant.glyphY + 8}`}
          />
        </g>
      </Show>
      <text id={style.participantLabel} text-anchor="middle">
        <For each={props.participant.lines}>
          {(line, index) => (
            <tspan
              x={props.participant.x}
              y={
                props.participant.labelFirstLineY +
                index() * props.metrics.participantLabelLineHeight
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

function MessageRow(props: {
  message: SequencePositionedMessage;
  metrics: SequenceMetrics;
  selected: boolean;
  solidMarker: string;
  openMarker: string;
  accentSolidMarker: string;
  accentOpenMarker: string;
}): JSX.Element {
  const marker = (): string | undefined => {
    if (!props.message.arrow) {
      return undefined;
    }
    if (props.message.line === "dashed") {
      return `url(#${props.selected ? props.accentOpenMarker : props.openMarker})`;
    }
    return `url(#${props.selected ? props.accentSolidMarker : props.solidMarker})`;
  };

  return (
    <g
      id={style.message}
      data-edge-id={props.message.id}
      data-selected={props.selected ? "true" : undefined}
      class={{ [style.messageSelected]: props.selected }}
    >
      <path
        id={style.messageLine}
        class={{
          [style.messageDashed]: props.message.line === "dashed",
          [style.messageSelf]: props.message.self,
        }}
        d={props.message.path}
        marker-end={marker()}
      />
      {/* Wide transparent hit stroke; the visible line keeps its weight. */}
      <path id={style.messageHit} d={props.message.path} />
      <text id={style.messageLabel} text-anchor={props.message.labelAnchor}>
        <For each={props.message.lines}>
          {(line, index) => (
            <tspan
              x={props.message.labelX}
              y={
                props.message.labelY +
                index() * props.metrics.messageLabelLineHeight +
                props.metrics.messageLabelLineHeight / 2
              }
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
      <Show when={props.message.badge}>
        {(badge) => (
          <g id={style.numberBadge}>
            <rect
              id={style.numberBadgeBox}
              x={badge().x}
              y={badge().y}
              width={badge().size}
              height={badge().size}
              rx={badge().size / 2}
            />
            <text
              id={style.numberBadgeText}
              x={badge().x + badge().size / 2}
              y={badge().y + badge().size / 2}
              text-anchor="middle"
              dominant-baseline="central"
            >
              {props.message.number}
            </text>
          </g>
        )}
      </Show>
    </g>
  );
}

function NoteRow(props: {
  note: SequencePositionedNote;
  metrics: SequenceMetrics;
}): JSX.Element {
  return (
    <g id={style.note}>
      <rect
        id={style.noteUnderlay}
        x={props.note.x}
        y={props.note.y}
        width={props.note.width}
        height={props.note.height}
        rx={props.metrics.noteRadius}
      />
      <rect
        id={style.noteBox}
        x={props.note.x}
        y={props.note.y}
        width={props.note.width}
        height={props.note.height}
        rx={props.metrics.noteRadius}
      />
      <text id={style.noteText}>
        <For each={props.note.lines}>
          {(line, index) => (
            <tspan
              x={props.note.textX}
              y={
                props.note.textFirstLineY +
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

function BlockTags(props: {
  block: SequencePositionedBlock;
  metrics: SequenceMetrics;
}): JSX.Element {
  return (
    <g id={style.blockTag}>
      <rect
        id={style.blockBand}
        x={props.block.x}
        y={props.block.y}
        width={props.block.width}
        height={props.block.headerHeight}
        rx={props.metrics.blockRadius}
      />
      <text
        id={style.blockKind}
        x={props.block.x + props.metrics.blockHeaderPaddingX}
        y={props.block.labelFirstLineY}
        dominant-baseline="middle"
      >
        {props.block.tag}
      </text>
      <text id={style.blockLabelText}>
        <For each={props.block.lines}>
          {(line, index) => (
            <tspan
              x={props.block.labelX}
              y={
                props.block.labelFirstLineY +
                index() * props.metrics.blockLabelLineHeight
              }
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
      <For each={props.block.dividers}>
        {(divider) => (
          <g id={style.blockDivider}>
            <line
              id={style.dividerLine}
              x1={divider.x1}
              x2={divider.x2}
              y1={divider.y}
              y2={divider.y}
            />
            <text
              id={style.dividerKind}
              x={divider.x1}
              y={divider.labelFirstLineY}
              dominant-baseline="middle"
            >
              {divider.tag}
            </text>
            <text id={style.dividerLabelText}>
              <For each={divider.lines}>
                {(line, index) => (
                  <tspan
                    x={divider.labelX}
                    y={
                      divider.labelFirstLineY +
                      index() * props.metrics.blockLabelLineHeight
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
      </For>
    </g>
  );
}

function StickyAltUnitRow(props: {
  unit: SequenceStickyAltUnit;
  block: SequencePositionedBlock;
  metrics: SequenceMetrics;
}): JSX.Element {
  const headerFirstLineY = (): number =>
    props.unit.y +
    props.unit.headerHeight / 2 -
    ((props.block.lines.length - 1) * props.metrics.blockLabelLineHeight) / 2;

  return (
    <g id={style.stickyAlt}>
      <rect
        id={style.stickyUnderlay}
        x={props.block.x}
        y={props.unit.y}
        width={props.block.width}
        height={props.unit.height}
        rx={props.metrics.blockRadius}
      />
      <rect
        id={style.stickyBand}
        x={props.block.x}
        y={props.unit.y}
        width={props.block.width}
        height={props.unit.headerHeight}
        rx={props.metrics.blockRadius}
      />
      <text
        id={style.stickyBlockKind}
        x={props.block.x + props.metrics.blockHeaderPaddingX}
        y={headerFirstLineY()}
        dominant-baseline="middle"
      >
        {props.block.tag}
      </text>
      <text id={style.stickyBlockLabel}>
        <For each={props.block.lines}>
          {(line, index) => (
            <tspan
              x={props.block.labelX}
              y={
                headerFirstLineY() +
                index() * props.metrics.blockLabelLineHeight
              }
              dominant-baseline="middle"
            >
              {line}
            </tspan>
          )}
        </For>
      </text>
      <Show when={props.unit.divider}>
        {(divider) => (
          <g id={style.stickyDivider}>
            <rect
              id={style.stickyDividerBand}
              x={props.block.x}
              y={props.unit.dividerY ?? 0}
              width={props.block.width}
              height={props.unit.dividerHeight}
            />
            <line
              id={style.stickyDividerLine}
              x1={divider().x1}
              x2={divider().x2}
              y1={(props.unit.dividerY ?? 0) + 4}
              y2={(props.unit.dividerY ?? 0) + 4}
            />
            <text
              id={style.stickyDividerKind}
              x={divider().x1}
              y={(props.unit.dividerY ?? 0) + 12 + props.metrics.blockLabelLineHeight / 2}
              dominant-baseline="middle"
            >
              {divider().tag}
            </text>
            <text id={style.stickyDividerLabel}>
              <For each={divider().lines}>
                {(line, index) => (
                  <tspan
                    x={divider().labelX}
                    y={
                      (props.unit.dividerY ?? 0) +
                      12 +
                      props.metrics.blockLabelLineHeight / 2 +
                      index() * props.metrics.blockLabelLineHeight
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
    </g>
  );
}

/**
 * The rendered sequence diagram. Purely presentational: it has no pointer
 * handlers and does not intercept gestures, so the reader canvas owns panning
 * and zooming. Participant headers and the active alt/else stack pin to the
 * top of the scroll viewport on the client; server markup keeps the natural
 * positions.
 */
export default function SequenceView(props: SequenceViewProps): JSX.Element {
  const metrics = (): SequenceMetrics =>
    props.metrics ?? DEFAULT_SEQUENCE_METRICS;
  const solidMarker = (): string => `seq-arrow-solid-${props.slug}`;
  const openMarker = (): string => `seq-arrow-open-${props.slug}`;
  const accentSolidMarker = (): string => `seq-arrow-solid-accent-${props.slug}`;
  const accentOpenMarker = (): string => `seq-arrow-open-accent-${props.slug}`;
  const titleId = (): string => `seq-title-${props.slug}`;
  const descriptionId = (): string => `seq-desc-${props.slug}`;

  const [scrollTop, setScrollTop] = createSignal<number>(0);
  const [viewportHeight, setViewportHeight] = createSignal<number>(0);
  const [scale, setScale] = createSignal<number>(1);
  let svgElement: SVGSVGElement | undefined;
  let measure: (() => void) | undefined;

  const naturalHeaderTop = (): number =>
    props.layout.participants[0]?.y ?? 0;
  const headerHeight = (): number =>
    props.layout.participants.reduce(
      (tallest: number, participant: SequencePositionedParticipant): number =>
        Math.max(tallest, participant.height),
      0,
    );

  const geometry = createMemo(() =>
    stickyGeometry({
      scrollTop: scrollTop(),
      viewportHeight: viewportHeight(),
      scale: scale(),
      naturalHeaderTop: naturalHeaderTop(),
      headerHeight: headerHeight(),
    }),
  );

  const altGap = (): number => STICKY_GAP / Math.max(MIN_SCALE, scale());

  const stickyUnits = createMemo<readonly SequenceStickyAltUnit[]>(() =>
    stickyAltStack({
      blocks: props.layout.blocks,
      anchor: geometry().anchor,
      gap: altGap(),
      scrollTop: scrollTop(),
      metrics: metrics(),
    }),
  );

  const blockOf = (id: string): SequencePositionedBlock | undefined =>
    props.layout.blocks.find(
      (block: SequencePositionedBlock): boolean => block.id === id,
    );

  /*
   * The viewport is the scroll container the reader canvas renders into. The
   * sticky math runs only after mount and only when that ancestor exists, so
   * SSR and standalone renders keep the natural positions.
   */
  onSettled(() => {
    const element: SVGSVGElement | undefined = svgElement;
    if (element === undefined) {
      return;
    }
    const viewport: HTMLElement | null = element.closest<HTMLElement>(
      "[data-diagram-viewport]",
    );
    if (viewport === null) {
      return;
    }
    const update = (): void => {
      setScrollTop(viewport.scrollTop);
      setViewportHeight(viewport.clientHeight);
      setScale(readScale(element, props.layout.width));
    };
    measure = update;
    update();

    viewport.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(update);
      resizeObserver.observe(viewport);
    }

    // Zoom changes rewrite the scaler's inline transform, not its box, so a
    // style mutation is the reliable trigger.
    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined") {
      mutationObserver = new MutationObserver(update);
      mutationObserver.observe(viewport, {
        attributes: true,
        attributeFilter: ["style"],
        subtree: true,
      });
    }

    return () => {
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      measure = undefined;
    };
  });

  // A new layout invalidates the measurements from the old one.
  createEffect(
    () => props.layout,
    () => {
      measure?.();
    },
  );

  const participantTransform = (): string | undefined =>
    geometry().participantOffset > 0
      ? `translate(0 ${geometry().participantOffset})`
      : undefined;

  return (
    <figure id={style.sequence}>
      <svg
        id={style.svg}
        ref={(element: SVGSVGElement) => {
          svgElement = element;
        }}
        xmlns="http://www.w3.org/2000/svg"
        width={props.layout.width}
        height={props.layout.height}
        viewBox={`0 0 ${props.layout.width} ${props.layout.height}`}
        role="img"
        aria-labelledby={titleId()}
        aria-describedby={descriptionId()}
      >
        <title id={titleId()}>{props.title}</title>
        <desc id={descriptionId()}>{describe(props.layout)}</desc>
        <defs>
          <marker
            id={solidMarker()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowSolid} d="M0,0 L8,3 L0,6 Z" />
          </marker>
          <marker
            id={openMarker()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowOpen} d="M0,0 L8,3 L0,6" />
          </marker>
          <marker
            id={accentSolidMarker()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowSolidAccent} d="M0,0 L8,3 L0,6 Z" />
          </marker>
          <marker
            id={accentOpenMarker()}
            viewBox="0 0 8 6"
            refX="8"
            refY="3"
            markerWidth={metrics().arrowLength}
            markerHeight={metrics().arrowWidth}
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path id={style.arrowOpenAccent} d="M0,0 L8,3 L0,6" />
          </marker>
        </defs>
        <g id={style.rects} aria-hidden="true">
          <For each={props.layout.rects}>
            {(rect) => (
              <rect
                id={style.rectBand}
                x={rect.x}
                y={rect.y}
                width={rect.width}
                height={rect.height}
                rx={rect.radius}
              />
            )}
          </For>
        </g>
        <g id={style.blocks} aria-hidden="true">
          <For each={props.layout.blocks}>
            {(block) => (
              <g id={style.blockFrame}>
                <rect
                  id={style.blockOutline}
                  x={block.x}
                  y={block.y}
                  width={block.width}
                  height={block.height}
                  rx={metrics().blockRadius}
                />
              </g>
            )}
          </For>
        </g>
        <g id={style.lifelines} aria-hidden="true">
          <For each={props.layout.participants}>
            {(participant) => (
              <line
                id={style.lifeline}
                x1={participant.x}
                x2={participant.x}
                y1={participant.lifelineTop}
                y2={participant.lifelineBottom}
              />
            )}
          </For>
        </g>
        <g id={style.blockLabels} aria-hidden="true">
          <For each={props.layout.blocks}>
            {(block) => <BlockTags block={block} metrics={metrics()} />}
          </For>
        </g>
        <g id={style.notes} aria-hidden="true">
          <For each={props.layout.notes}>
            {(note) => <NoteRow note={note} metrics={metrics()} />}
          </For>
        </g>
        <g id={style.messages} aria-hidden="true">
          <For each={props.layout.messages}>
            {(message) => (
              <MessageRow
                message={message}
                metrics={metrics()}
                selected={edgeSelected(props.selection, message.id)}
                solidMarker={solidMarker()}
                openMarker={openMarker()}
                accentSolidMarker={accentSolidMarker()}
                accentOpenMarker={accentOpenMarker()}
              />
            )}
          </For>
        </g>
        {/* Sticky clones are decorative duplicates: hidden from assistive tech. */}
        <g id={style.stickyAlts} aria-hidden="true">
          <For each={stickyUnits()}>
            {(unit) => {
              const block: SequencePositionedBlock | undefined = blockOf(
                unit.blockId,
              );
              return (
                <Show when={block}>
                  {(current) => (
                    <StickyAltUnitRow
                      unit={unit}
                      block={current()}
                      metrics={metrics()}
                    />
                  )}
                </Show>
              );
            }}
          </For>
        </g>
        <g
          id={style.participants}
          aria-hidden="true"
          transform={participantTransform()}
        >
          <For each={props.layout.participants}>
            {(participant) => (
              <ParticipantHeader
                participant={participant}
                metrics={metrics()}
                selected={nodeSelected(props.selection, participant.id)}
              />
            )}
          </For>
        </g>
      </svg>
    </figure>
  );
}
