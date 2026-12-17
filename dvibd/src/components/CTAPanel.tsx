import type { JSX } from "@solidjs/web";
import style from "../styles/components/CTAPanel.module.css";

export interface CTAPanelProps {
  title: string;
  body: string;
  tone?: "accent" | "surface";
  children?: JSX.Element;
}

export default function CTAPanel(props: CTAPanelProps): JSX.Element {
  return (
    <section
      id={style.ctaPanel}
      class={props.tone === "surface" ? style.surface : style.accent}
    >
      <h2>{props.title}</h2>
      <p>{props.body}</p>
      <div id={style.ctaActions}>{props.children}</div>
    </section>
  );
}
