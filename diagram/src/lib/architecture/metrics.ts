import type { ArchitectureMetrics } from "./types";

/**
 * The architecture metrics from `.superdesign/diagram.md` section 14
 * (14.4-14.6).
 *
 * These are the design values for the pure layout, not new style tokens: every
 * value maps to an existing Indigo dusk token, type step, or radius. The
 * character widths are browser-tunable glyph estimators, not type.
 */
export const DEFAULT_ARCHITECTURE_METRICS: ArchitectureMetrics = {
  serviceFontSize: 14,
  serviceLineHeight: 20.3,
  serviceCharWidth: 0.56,
  servicePaddingX: 16,
  servicePaddingY: 12,
  minServiceWidth: 140,
  maxServiceWidth: 280,
  minServiceHeight: 48,
  iconSize: 20,
  iconGap: 8,
  groupPadding: 48,
  groupTitleHeight: 32,
  groupTitleGap: 56,
  groupTitleFontSize: 12,
  groupTitleCharWidth: 0.56,
  minGroupWidth: 160,
  groupGap: 64,
  gridGap: 48,
  maxColumns: 6,
  cornerRadius: 10,
  groupCornerRadius: 16,
  junctionSize: 12,
  junctionClearance: 6,
  stubLength: 16,
  edgeCornerRadius: 6,
  edgeTrackGap: 16,
  edgeClearance: 16,
  edgeHopRadius: 6,
  arrowLength: 8,
  arrowWidth: 6,
  portSpacing: 16,
  portInset: 12,
  margin: 32,
  minCanvasWidth: 320,
  minCanvasHeight: 200,
};
