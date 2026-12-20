import type { JSX } from "@solidjs/web";
import { onSettled } from "solid-js";
import Glyph from "./Glyph";
import style from "../styles/components/SourceView.module.css";

/** DOM id of the source region, referenced by the header toggle. */
export const SOURCE_REGION_ID: string = "reader-source-region";

const SOURCE_TITLE_ID: string = "reader-source-title";

export interface SourceViewProps {
  source: string;
  fileName: string;
  /** Diagram title, used in the code region's accessible name. */
  title: string;
  onHide: () => void;
}

/**
 * The inline source view: the graph's text alternative. Opening it moves focus
 * to the code region; Escape closes it and the caller returns focus to the
 * header toggle. The source is plain text, never markup.
 */
export default function SourceView(props: SourceViewProps): JSX.Element {
  let codeElement: HTMLPreElement | undefined;

  onSettled(() => {
    codeElement?.focus();
  });

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onHide();
    }
  };

  return (
    <section
      id={SOURCE_REGION_ID}
      class={style.sourceView}
      aria-labelledby={SOURCE_TITLE_ID}
      onKeyDown={handleKeyDown}
    >
      <div id={style.sourceBar}>
        <div id={style.sourceHeading}>
          <Glyph name="source" />
          <h2 id={SOURCE_TITLE_ID}>Source</h2>
          <span id={style.sourceFile}>{props.fileName}</span>
        </div>
        <button
          id={style.hideButton}
          type="button"
          onClick={() => props.onHide()}
        >
          Hide source
        </button>
      </div>
      <div id={style.sourceCode}>
        <pre
          id={style.sourceText}
          tabindex="0"
          aria-label={`Mermaid source for ${props.title}`}
          ref={(element: HTMLPreElement) => {
            codeElement = element;
          }}
        >
          {props.source}
        </pre>
      </div>
    </section>
  );
}
