import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import style from "../styles/components/SectionHeading.module.css";

export interface SectionHeadingProps {
  id?: string;
  title: string;
  lead?: string;
  align?: "left" | "center";
  tone?: "default" | "inverse";
}

export default function SectionHeading(props: SectionHeadingProps): JSX.Element {
  return (
    <header
      id={style.sectionHeading}
      class={{
        [style.center]: props.align === "center",
        [style.inverse]: props.tone === "inverse",
      }}
    >
      <h2 id={props.id}>{props.title}</h2>
      <Show when={props.lead}>
        {(lead) => <p>{lead()}</p>}
      </Show>
    </header>
  );
}
