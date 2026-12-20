import type { FlowMetrics } from "./types";

/**
 * The confirmed reader metrics from `.superdesign/diagram.md` section 13.7.1.
 *
 * These are the design values for the pure layout, not new style tokens: the
 * GUI passes its own `FlowMetrics` where it needs to, and every value here maps
 * to an existing Indigo dusk token, type step, or radius. `labelCharWidth` and
 * `edgeLabelCharWidth` are browser-tunable glyph-width estimators, not type.
 */
export const DEFAULT_FLOW_METRICS: FlowMetrics = {
  labelFontSize: 14,
  labelLineHeight: 20.3,
  labelCharWidth: 0.56,
  labelPaddingX: 16,
  labelPaddingY: 12,
  minNodeWidth: 120,
  maxNodeWidth: 280,
  minNodeHeight: 44,
  diamondScale: 1.65,
  cylinderCapHeight: 14,
  nodeGap: 48,
  rankGap: 64,
  groupPadding: 20,
  groupLabelHeight: 32,
  groupGap: 16,
  edgeLabelFontSize: 12,
  edgeLabelLineHeight: 15.6,
  edgeLabelCharWidth: 0.56,
  edgeLabelPaddingX: 10,
  edgeLabelPaddingY: 4,
  maxEdgeLabelWidth: 180,
  edgeLabelOffset: 4,
  cornerRadius: 10,
  edgeCornerRadius: 6,
  arrowLength: 8,
  arrowWidth: 6,
  selfLoopSize: 24,
  dummyGap: 16,
  portInset: 12,
  margin: 32,
  edgeTrackGap: 12,
  edgeHopRadius: 6,
};

/** Group title type, shared by the SVG renderer and layout clearance. */
export const GROUP_TITLE_FONT_SIZE: number = 12;

/** Glyph-width estimator for the group title, same heuristic as labels. */
export const GROUP_TITLE_CHAR_WIDTH: number = 0.56;
