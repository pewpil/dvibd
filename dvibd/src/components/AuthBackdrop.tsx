import type { JSX } from "@solidjs/web";
import style from "../styles/components/AuthBackdrop.module.css";

export default function AuthBackdrop(): JSX.Element {
  return (
    <div id={style.authBackdrop} aria-hidden="true">
      <span id={style.glow} />
      <span id={style.ringOuter}>
        <span id={style.socialSatellite} />
        <span id={style.messageSatellite} />
      </span>
      <span id={style.ringInner} />
    </div>
  );
}
