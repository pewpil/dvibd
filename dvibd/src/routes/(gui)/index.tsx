import type { JSX } from "@solidjs/web";
import { Title } from "@solidjs/meta";
import { env } from "virtual:solid-env/client";
import BrandOrbit from "../../components/BrandOrbit";
import Button from "../../components/Button";
import CTAPanel from "../../components/CTAPanel";
import FeatureItem from "../../components/FeatureItem";
import MarketingShell from "../../components/MarketingShell";
import MessagePreview from "../../components/MessagePreview";
import Pill from "../../components/Pill";
import SectionHeading from "../../components/SectionHeading";
import SocialPreview from "../../components/SocialPreview";
import style from "../../styles/pages/(gui)/index.module.css";

export default function Home(): JSX.Element {
  return (
    <MarketingShell>
      <Title>dvibd</Title>
      <main id={style.home}>
        <section id={style.hero}>
          <div id={style.heroCopy}>
            <div id={style.pillSlot} class={style.enter}>
              <Pill tone="accent">Available now: social and message</Pill>
            </div>
            <h1 id={style.heroHeadline} class={style.enter}>
              Post slowly.
              <br />
              Talk directly.
            </h1>
            <p id={style.heroLead} class={style.enter}>
              dvibd makes social, a calmer feed, and message, a focused inbox
              for conversations. Two apps, one quiet place to connect.
            </p>
            <div id={style.heroActions} class={style.enter}>
              <Button variant="primary" href={env.VITE_SOCIAL_URL}>
                Explore social
              </Button>
              <Button variant="secondary" href={env.VITE_MESSAGE_URL}>
                Open message
              </Button>
            </div>
          </div>
          <div id={style.orbitSlot} class={style.enter}>
            <BrandOrbit />
          </div>
        </section>

        <section id="products" aria-label="Products">
          <div id={style.products}>
            <section aria-labelledby="social-heading">
              <SectionHeading
                id="social-heading"
                align="center"
                title="A feed that asks for less."
                lead="Read what you follow, discover what is new, and keep the posts you want for later."
              />
              <SocialPreview />
              <ul>
                <FeatureItem
                  compact
                  glyph="feed"
                  title="Discover and Following"
                  body="Two ways to read: what is new, and who you follow."
                />
                <FeatureItem
                  compact
                  glyph="chat"
                  title="Reply, repost, like, save"
                  body="Every action is one tap, and saved posts wait in Bookmarks."
                />
                <FeatureItem
                  compact
                  glyph="presence"
                  title="Profiles and communities"
                  body="Find people, follow them, and see where you belong."
                />
              </ul>
            </section>

            <section aria-labelledby="message-heading">
              <SectionHeading
                id="message-heading"
                align="center"
                title="Every conversation in one place."
                lead="Direct chats and community channels, with the presence and receipts that keep them clear."
              />
              <MessagePreview />
              <ul>
                <FeatureItem
                  compact
                  glyph="chat"
                  title="Direct and community"
                  body="One list for people and channels, one thread at a time."
                />
                <FeatureItem
                  compact
                  glyph="presence"
                  title="Presence and unread"
                  body="See who is online, what is unread, and when a reply was read."
                />
                <FeatureItem
                  compact
                  glyph="feed"
                  title="Search, join, mute"
                  body="Find people, join a channel, or quiet one when you need to."
                />
              </ul>
            </section>
          </div>
        </section>

        <section id={style.ctaSection}>
          <CTAPanel
            title="Take the quieter route."
            body="Start with the feed or open a conversation. Both are ready."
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
