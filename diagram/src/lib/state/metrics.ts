import type { FlowMetrics } from "../flowchart/types";
import { DEFAULT_FLOW_METRICS } from "../flowchart/metrics";

/**
 * Every visual number the state layout and view use.
 *
 * `flow` is the graph geometry reused from the flowchart layout (node sizing,
 * rank and node gaps, edge-label chip metrics, routing). The rest are the
 * state-specific additions: the start/end marker diameter and note card text
 * metrics. The values map to `.superdesign/diagram.md` section 16 and the
 * Indigo dusk tokens; none of them is a token themselves.
 */
export interface StateMetrics {
  /** Graph geometry handed to the flowchart layout adapter. */
  readonly flow: FlowMetrics;
  /** Diameter of an initial/final marker circle. */
  readonly markerSize: number;
  readonly noteFontSize: number;
  readonly noteLineHeight: number;
  /** Average lowercase glyph width as a fraction of the font size. */
  readonly noteCharWidth: number;
  readonly notePaddingX: number;
  readonly notePaddingY: number;
  readonly noteMinWidth: number;
  readonly noteMaxWidth: number;
  /** Gap between a note and its target state. */
  readonly noteGap: number;
  /** Minimum clearance a note keeps from states, labels and other notes. */
  readonly noteClearance: number;
  /** Adjacent slots tried per side before the overflow column. */
  readonly noteSearchSteps: number;
}

/** The confirmed values from `.superdesign/diagram.md` section 16. */
export const DEFAULT_STATE_METRICS: StateMetrics = {
  flow: {
    ...DEFAULT_FLOW_METRICS,
    maxNodeWidth: 240,
    nodeGap: 32,
    rankGap: 48,
  },
  markerSize: 24,
  noteFontSize: 12,
  noteLineHeight: 15.6,
  noteCharWidth: 0.56,
  notePaddingX: 12,
  notePaddingY: 8,
  noteMinWidth: 160,
  noteMaxWidth: 360,
  noteGap: 16,
  noteClearance: 8,
  noteSearchSteps: 12,
};
