import type { JSX } from "@solidjs/web";
import style from "../styles/components/AuthTopBar.module.css";
import BrandMark from "./BrandMark";
import ThemeToggle from "./ThemeToggle";

export default function AuthTopBar(): JSX.Element {
  return (
    <header id={style.authTopBar}>
      <a id={style.brandLockup} href="/">
        <BrandMark brand="dvibd" size={40} />
        <span id={style.wordmark}>dvibd</span>
      </a>
      <nav id={style.topActions} aria-label="Account">
        <a id={style.backLink} href="/">
          Back to home
        </a>
        <ThemeToggle />
      </nav>
    </header>
  );
}
