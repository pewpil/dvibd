import type { JSX } from "@solidjs/web";
import BrandMark from "./BrandMark";
import style from "../styles/components/BrandOrbit.module.css";

export interface BrandOrbitProps {
  compact?: boolean;
}

/**
 * The brand orbit: the dvibd monogram at the centre with the social and
 * message marks as satellites. Below 60em, and everywhere on About, it
 * collapses to the 342 x 140 mark strip.
 */
export default function BrandOrbit(props: BrandOrbitProps): JSX.Element {
  return (
    <div
      id={style.brandOrbit}
      class={props.compact === true ? style.compact : undefined}
      aria-hidden="true"
    >
      <div id={style.orbit}>
        <span id={style.glow} />
        <span id={style.ringOuter} />
        <span id={style.ringInner} />
        <span id={style.orbitCenter}>
          <BrandMark brand="dvibd" size={64} />
          <span>dvibd</span>
        </span>
        <span id={style.orbitSocial}>
          <BrandMark brand="social" size={64} />
          <span>social</span>
        </span>
        <span id={style.orbitMessage}>
          <BrandMark brand="message" size={64} />
          <span>message</span>
        </span>
      </div>
      <ul id={style.markStrip}>
        <li>
          <BrandMark brand="dvibd" size={40} />
          <span>dvibd</span>
        </li>
        <li>
          <BrandMark brand="social" size={40} />
          <span>social</span>
        </li>
        <li>
          <BrandMark brand="message" size={40} />
          <span>message</span>
        </li>
      </ul>
    </div>
  );
}
