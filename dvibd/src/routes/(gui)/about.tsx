import type { JSX } from "@solidjs/web";
import { Title } from "@solidjs/meta";
import { env } from "virtual:solid-env/client";
import BrandOrbit from "../../components/BrandOrbit";
import Button from "../../components/Button";
import CTAPanel from "../../components/CTAPanel";
import FeatureItem from "../../components/FeatureItem";
import MarketingShell from "../../components/MarketingShell";
import Pill from "../../components/Pill";
import ProductCard from "../../components/ProductCard";
import SectionHeading from "../../components/SectionHeading";
import style from "../../styles/pages/(gui)/about.module.css";

export default function About(): JSX.Element {
  return (
    <MarketingShell>
      <Title>About dvibd</Title>
      <main id={style.about}>
        <section id={style.intro}>
          <div id={style.pillSlot} class={style.enter}>
            <Pill tone="neutral">About dvibd</Pill>
          </div>
          <h1 id={style.aboutHeadline} class={style.enter}>
            Two apps, one quiet place.
          </h1>
          <p id={style.aboutLead} class={style.enter}>
            dvibd builds social, a calmer feed, and message, a focused inbox
            for conversations. One design system, two paces of connecting.
          </p>
          <div id={style.orbitSlot} class={style.enter}>
            <BrandOrbit compact />
          </div>
        </section>

        <section id={style.products} aria-labelledby="products-heading">
          <SectionHeading
            id="products-heading"
            align="center"
            title="Two apps, built for different paces."
            lead="Each app keeps the density its job needs, and the same accent, glass, radius and focus behavior."
          />
          <div id={style.cardRow}>
            <ProductCard
              app="social"
              title="A calmer feed."
              description="Read what you follow, discover what is new, and keep the posts you want for later."
              actionLabel="Open social"
              href={env.VITE_SOCIAL_URL}
            />
            <ProductCard
              app="message"
              title="A focused inbox."
              description="Direct chats and community channels, with presence and read receipts that keep them clear."
              actionLabel="Open message"
              href={env.VITE_MESSAGE_URL}
            />
          </div>
        </section>

        <section id={style.principles} aria-labelledby="principles-heading">
          <SectionHeading
            id="principles-heading"
            title="One system, two densities."
            lead="The shared choices that make both apps feel like dvibd."
          />
          <ul id={style.featureRow}>
            <FeatureItem
              compact
              glyph="feed"
              title="One shared system"
              body="The same tokens, type and focus behavior across both apps."
            />
            <FeatureItem
              compact
              glyph="presence"
              title="Density follows the job"
              body="The feed stays calm and readable. Messages stay dense and quick."
            />
            <FeatureItem
              compact
              glyph="chat"
              title="Light and dark, by choice"
              body="Both apps follow your theme and your system setting."
            />
          </ul>
        </section>

        <section id={style.ctaSection}>
          <CTAPanel
            title="Start with one app."
            body="Open the feed or a conversation. Both are ready."
          >
            <Button variant="inverse" href={env.VITE_SOCIAL_URL}>
              Explore social
            </Button>
            <Button variant="secondary" href={env.VITE_MESSAGE_URL}>
              Open message
            </Button>
          </CTAPanel>
        </section>
      </main>
    </MarketingShell>
  );
}
