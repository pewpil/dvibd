import { createMemo, For, type ParentProps } from "solid-js";
import {
  getCommunities,
  getSuggestedProfiles,
  getTrending,
} from "../lib/demo";
import SideNav from "../components/SideNav";
import ThemeToggle from "../components/ThemeToggle";
import Section from "../components/(home)/explore-division/Section";
import Trend from "../components/(home)/explore-division/Trend";
import User from "../components/(home)/explore-division/user";
import Community from "../components/(home)/explore-division/Community";
import type {
  CommunitySummary,
  SuggestedProfile,
  TrendTopic,
} from "../types/social";
import style from "../styles/pages/(home).module.css";

export default function HomeLayout(props: ParentProps) {
  const trending = createMemo<TrendTopic[]>(() => getTrending());
  const suggested = createMemo<SuggestedProfile[]>(() =>
    getSuggestedProfiles(),
  );
  const communities = createMemo<CommunitySummary[]>(() => getCommunities());

  return (
    <div id={style.homeLayout}>
      <ThemeToggle hideOnMobile />
      <SideNav />
      <main id={style.feed}>{props.children}</main>
      <aside id={style.explore}>
        <form id={style.exploreSearch} role="search">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4.2-4.2" />
          </svg>
          <input type="search" placeholder="Search" aria-label="Search" />
        </form>
        <Section title="Trending">
          <ol>
            <For each={trending()}>
              {(topic) => <Trend topic={topic} />}
            </For>
          </ol>
        </Section>
        <Section title="Users">
          <ul>
            <For each={suggested()}>
              {(user) => <User user={user} />}
            </For>
          </ul>
        </Section>
        <Section title="Community">
          <ul>
            <For each={communities()}>
              {(community) => <Community community={community} />}
            </For>
          </ul>
        </Section>
        <ul id={style.legalList}>
          <li>
            <a href="/terms">Terms</a>
          </li>
          <li>
            <a href="/privacy">Privacy</a>
          </li>
          <li>
            <a href="/cookies">Cookies</a>
          </li>
          <li>
            <a href="/about">About</a>
          </li>
        </ul>
      </aside>
    </div>
  );
}
