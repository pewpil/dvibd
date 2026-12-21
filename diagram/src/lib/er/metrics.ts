import type { ErMetrics } from "./types";

/**
 * The ER metrics from `.superdesign/diagram.md` section 17.
 *
 * These are the design values for the pure layout, not new style tokens: the
 * GUI passes its own `ErMetrics` where it needs to, and every value maps to an
 * existing Indigo dusk token, type step, or radius. The char-width values are
 * browser-tunable glyph-width estimators, not type.
 */
export const DEFAULT_ER_METRICS: ErMetrics = {
  headerFontSize: 13,
  headerLineHeight: 16.9,
  headerCharWidth: 0.56,
  headerHeight: 40,
  attributeFontSize: 12,
  attributeLineHeight: 15.6,
  attributeCharWidth: 0.56,
  attributeRowHeight: 22,
  commentGap: 2,
  keyFontSize: 12,
  keyCharWidth: 0.56,
  keyHeight: 16,
  keyPaddingX: 4,
  keyGap: 4,
  keyRadius: 4,
  cardPaddingX: 12,
  cardPaddingBottom: 12,
  cardRadius: 10,
  minCardWidth: 240,
  maxCardWidth: 360,
  rowGap: 4,
  gridGapX: 96,
  gridGapY: 96,
  channelWidth: 16,
  /** Distance between adjacent routing lanes inside one grid gap. */
  laneSpacing: 20,
  /** Minimum distance a routed segment keeps from a card's bounds. */
  routeClearance: 16,
  parallelOffset: 8,
  fieldAnchorSpacing: 12,
  fieldPortPadding: 6,
  markerZone: 20,
  markerTickGap: 4,
  markerTickLength: 10,
  markerCircleRadius: 3,
  crowFootLength: 8,
  crowFootSpread: 5,
  edgeCornerRadius: 6,
  labelFontSize: 12,
  labelLineHeight: 15.6,
  labelCharWidth: 0.56,
  labelPaddingX: 10,
  labelPaddingY: 4,
  maxLabelWidth: 180,
  labelGap: 8,
  /** Minimum clear gap between a label chip and anything it is not attached to. */
  labelClearance: 8,
  selfLoopSize: 24,
  selfLoopOffset: 8,
  margin: 32,
  bendPenalty: 24,
  occupancyPenalty: 360,
};
