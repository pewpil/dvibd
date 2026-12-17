import type { JSX } from "@solidjs/web";
import style from "../styles/components/BrandMark.module.css";

/**
 * The dvibd monogram reused as the diagram app mark until a diagram-specific
 * mark is approved. The geometry is the canonical 64 unit shell; the rendered
 * size is 40, the 0.625 scale the design record asks for.
 */
export default function BrandMark(): JSX.Element {
  return (
    <svg
      id={style.brandMark}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width="40"
      height="40"
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="18" fill="#6d5dfc" />
      <g fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round">
        <line x1="43" y1="14" x2="43" y2="50" />
        <circle cx="32" cy="39" r="11" />
      </g>
    </svg>
  );
}
