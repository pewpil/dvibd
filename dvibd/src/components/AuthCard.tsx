import type { JSX } from "@solidjs/web";
import style from "../styles/components/AuthCard.module.css";

export interface AuthCardProps {
  title: string;
  lead: string;
  children: JSX.Element;
}

export default function AuthCard(props: AuthCardProps): JSX.Element {
  return (
    <section id={style.authCard} aria-labelledby={style.authTitle}>
      <header id={style.authIntro}>
        <h1 id={style.authTitle}>{props.title}</h1>
        <p id={style.authLead}>{props.lead}</p>
      </header>
      {props.children}
    </section>
  );
}
