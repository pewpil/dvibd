import type { JSX } from "@solidjs/web";
import style from "../styles/components/AuthSwitch.module.css";

export interface AuthSwitchProps {
  prompt: string;
  linkLabel: string;
  href: string;
}

export default function AuthSwitch(props: AuthSwitchProps): JSX.Element {
  return (
    <p id={style.authSwitch}>
      <span id={style.authPrompt}>{props.prompt}</span>
      <a id={style.authSwitchLink} href={props.href}>
        {props.linkLabel}
      </a>
    </p>
  );
}
