import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { DEFAULT_SEQUENCE_METRICS } from "../lib/sequence/metrics";
import type {
  SequenceLayout,
  SequenceMetrics,
  SequencePositionedBlock,
  SequencePositionedMessage,
  SequencePositionedNote,
  SequencePositionedParticipant,
} from "../lib/sequence/types";
import style from "../styles/components/SequenceView.module.css";

export interface SequenceViewProps {
  layout: SequenceLayout;
  /** Visible diagram title, also the SVG accessible name. */
  title: string;
  /** Stable per-diagram key for marker ids. */
  slug: string;
  metrics?: SequenceMetrics;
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
}): JSX.Element {
  return (
    <g id={style.participant}>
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
  solidMarker: string;
  openMarker: string;
}): JSX.Element {
  return (
    <g id={style.message}>
      <path
        id={style.messageLine}
        class={{
          [style.messageDashed]: props.message.line === "dashed",
          [style.messageSelf]: props.message.self,
        }}
        d={props.message.path}
        marker-end={
          props.message.arrow
            ? `url(#${props.message.line === "dashed" ? props.openMarker : props.solidMarker})`
            : undefined
        }
      />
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

/**
 * The rendered sequence diagram. Purely presentational: it has no handlers
 * and does not intercept pointer events, so the reader canvas owns panning
 * and zooming.
 */
export default function SequenceView(props: SequenceViewProps): JSX.Element {
  const metrics = (): SequenceMetrics =>
    props.metrics ?? DEFAULT_SEQUENCE_METRICS;
  const solidMarker = (): string => `seq-arrow-solid-${props.slug}`;
  const openMarker = (): string => `seq-arrow-open-${props.slug}`;
  const titleId = (): string => `seq-title-${props.slug}`;
  const descriptionId = (): string => `seq-desc-${props.slug}`;

  return (
    <figure id={style.sequence}>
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
                solidMarker={solidMarker()}
                openMarker={openMarker()}
              />
            )}
          </For>
        </g>
        <g id={style.participants} aria-hidden="true">
          <For each={props.layout.participants}>
            {(participant) => (
              <ParticipantHeader
                participant={participant}
                metrics={metrics()}
              />
            )}
          </For>
        </g>
      </svg>
    </figure>
  );
}
