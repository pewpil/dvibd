import type { JSX } from "@solidjs/web";
import { Title } from "@solidjs/meta";
import { env } from "virtual:solid-env/client";
import ContactForm from "../../components/ContactForm";
import MarketingShell from "../../components/MarketingShell";
import style from "../../styles/pages/(gui)/contact.module.css";

export default function Contact(): JSX.Element {
  return (
    <MarketingShell>
      <Title>Contact dvibd</Title>
      <main id={style.contact}>
        <section id={style.intro}>
          <h1 id={style.contactHeadline} class={style.enter}>
            Say hello.
          </h1>
          <p id={style.contactLead} class={style.enter}>
            Questions, feedback, or a bug to report? Send a note about social,
            message, or dvibd.
          </p>
        </section>

        <section id={style.formSection}>
          <div id={style.contextColumn} class={style.enter}>
            <h2>Send a message.</h2>
            <p>
              Tell us what you were doing and what happened. Name the app if it
              matters.
            </p>
            <p id={style.listLabel}>What to include</p>
            <ul id={style.includeList}>
              <li>1. Which app: social, message, or dvibd.</li>
              <li>2. What you expected and what happened.</li>
              <li>3. Your browser or device, if it helps.</li>
            </ul>
            <div id={style.contextLinks}>
              <a href="/about">About dvibd</a>
              <a href={env.VITE_SOCIAL_URL}>Open social</a>
            </div>
          </div>
          <div id={style.formCardSlot} class={style.enter}>
            <ContactForm />
          </div>
        </section>
      </main>
    </MarketingShell>
  );
}
