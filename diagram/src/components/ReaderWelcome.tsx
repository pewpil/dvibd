import type { JSX } from "@solidjs/web";
import style from "../styles/components/ReaderWelcome.module.css";

/** The reader's default state while no diagram is open. */
export default function ReaderWelcome(): JSX.Element {
  return (
    <div id={style.readerWelcome}>
      <h1 id={style.title}>Nothing open yet.</h1>
      <p id={style.body}>Pick a diagram from the library to read it here.</p>
    </div>
  );
}
