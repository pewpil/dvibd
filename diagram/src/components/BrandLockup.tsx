import type { JSX } from "@solidjs/web";
import BrandMark from "./BrandMark";
import style from "../styles/components/BrandLockup.module.css";

export interface BrandLockupProps {
  /** Fill the available row width (the mobile top bar). */
  grow?: boolean;
}

/** The app mark plus the `diagram` wordmark. Decorative for screen readers. */
export default function BrandLockup(props: BrandLockupProps): JSX.Element {
  return (
    <div
      id={style.brandLockup}
      class={{ [style.grow]: props.grow === true }}
    >
      <BrandMark />
      <span id={style.wordmark}>diagram</span>
    </div>
  );
}
