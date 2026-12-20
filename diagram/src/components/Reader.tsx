import type { JSX } from "@solidjs/web";
import ReaderWelcome from "./ReaderWelcome";
import style from "../styles/components/Reader.module.css";

/**
 * The menu's paper reading surface. It keeps the reader welcome until a
 * diagram is opened from the library; the /d/:slug route renders the
 * flowchart reader instead.
 */
export default function Reader(): JSX.Element {
  return (
    <main id={style.reader}>
      <ReaderWelcome />
    </main>
  );
}
