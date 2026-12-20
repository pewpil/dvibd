import type { ArchitectureIconKind } from "./types";

/**
 * The five built-in Mermaid architecture icons plus the unknown fallback.
 * Mermaid allows any icon-pack name, so an unrecognized name is never an
 * empty slot: it resolves to the `unknown` variant.
 */
const ICON_KINDS: Readonly<Record<string, ArchitectureIconKind>> = {
  cloud: "cloud",
  database: "database",
  disk: "disk",
  internet: "internet",
  server: "server",
};

/**
 * Resolve a raw Mermaid icon name to a drawable kind.
 * Returns null when the source declared no icon at all.
 */
export function resolveArchitectureIcon(
  raw: string | null,
): ArchitectureIconKind | null {
  if (raw === null) {
    return null;
  }
  const key: string = raw.trim().toLowerCase();
  if (key === "") {
    return null;
  }
  return ICON_KINDS[key] ?? "unknown";
}
