import type { JSX } from "@solidjs/web";
import style from "../styles/components/Pill.module.css";

export interface PillProps {
  children: JSX.Element;
  tone?: "accent" | "neutral" | "glass";
}

export default function Pill(props: PillProps): JSX.Element {
  return (
    <span id={style.pill} class={style[props.tone ?? "neutral"]}>
      {props.children}
    </span>
  );
}
