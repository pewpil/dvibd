import type { ParentProps } from "solid-js";
import type { JSX } from "@solidjs/web";
import style from "../../../styles/components/(home)/explore-division/Section.module.css";

interface SectionProps extends ParentProps {
  title: string;
}

export default function Section(props: SectionProps): JSX.Element {
  return (
    <section id={style.section}>
      <h2>{props.title}</h2>
      {props.children}
    </section>
  );
}
