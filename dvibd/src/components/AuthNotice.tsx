import type { JSX } from "@solidjs/web";
import style from "../styles/components/AuthNotice.module.css";
import FormNotice from "./FormNotice";

export interface AuthNoticeProps {
  lines: readonly string[];
}

export default function AuthNotice(props: AuthNoticeProps): JSX.Element {
  return (
    <div id={style.authNotice}>
      <FormNotice tone="error" role="alert">
        <span id={style.authNoticeMessage}>{props.lines.join("\n")}</span>
      </FormNotice>
    </div>
  );
}
