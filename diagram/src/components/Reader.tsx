import type { JSX } from "@solidjs/web";
import ReaderWelcome from "./ReaderWelcome";
import style from "../styles/components/Reader.module.css";

/** The paper reading surface. The reader route is planned; the welcome is
 * its default state until a diagram opens. */
export default function Reader(): JSX.Element {
  return (
    <main id={style.reader}>
      <ReaderWelcome />
    </main>
  );
}
