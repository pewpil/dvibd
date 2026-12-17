import type { JSX } from "@solidjs/web";
import style from "../styles/components/FormNotice.module.css";

export interface FormNoticeProps {
  tone: "error" | "success" | "info";
  children: JSX.Element;
  role?: "alert" | "status";
}

/**
 * Inline form feedback. Errors announce assertively; everything else is a
 * polite status. Children may hold one or more text lines.
 */
export default function FormNotice(props: FormNoticeProps): JSX.Element {
  const role = (): "alert" | "status" =>
    props.role ?? (props.tone === "error" ? "alert" : "status");

  return (
    <div id={style.formNotice} class={style[props.tone]} role={role()}>
      {props.children}
    </div>
  );
}
