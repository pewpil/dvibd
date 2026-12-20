import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, test } from "vitest";
import ArchitectureIcon from "./ArchitectureIcon";
import type { ArchitectureIconKind } from "../lib/architecture/types";

const KINDS: readonly ArchitectureIconKind[] = [
  "cloud",
  "database",
  "disk",
  "internet",
  "server",
  "unknown",
];

function renderIcon(
  icon: ArchitectureIconKind,
  x?: number,
  y?: number,
  size?: number,
): ReturnType<typeof render> {
  return render(() => <ArchitectureIcon icon={icon} x={x} y={y} size={size} />);
}

function iconGroup(container: HTMLElement): SVGGElement {
  const group: SVGGElement | null = container.querySelector("g[data-icon]");
  if (group === null) {
    throw new Error("Expected an icon group");
  }
  return group;
}

afterEach(() => {
  cleanup();
});

describe("ArchitectureIcon", () => {
  test("draws a distinct glyph for each of the six variants", () => {
    const signatures: string[] = [];
    for (const kind of KINDS) {
      const { container } = renderIcon(kind);
      const group: SVGGElement = iconGroup(container);
      expect(group.getAttribute("data-icon")).toBe(kind);
      expect(group.getAttribute("aria-hidden")).toBe("true");
      const paths: Element[] = Array.from(group.querySelectorAll("path"));
      expect(paths.length).toBeGreaterThan(0);
      const signature: string = paths
        .map((path: Element): string => path.getAttribute("d") ?? "")
        .join("|");
      expect(signature).not.toBe("");
      signatures.push(signature);
      cleanup();
    }
    expect(new Set<string>(signatures).size).toBe(KINDS.length);
  });

  test("defaults to the origin at the design size", () => {
    const { container } = renderIcon("server");
    expect(iconGroup(container).getAttribute("transform")).toBe(
      "translate(0 0) scale(1)",
    );
  });

  test("places and scales the box from props", () => {
    const { container } = renderIcon("cloud", 10, 20, 40);
    expect(iconGroup(container).getAttribute("transform")).toBe(
      "translate(10 20) scale(2)",
    );
  });
});
