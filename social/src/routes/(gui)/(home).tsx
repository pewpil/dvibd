import { createMemo, Errored, For, Loading, Show, type ParentProps } from "solid-js";
import {
  getCommunities,
  getSuggestedProfiles,
  getTrending,
} from "../../server/discover";
import SideNav from "../../components/SideNav";
import ThemeToggle from "../../components/ThemeToggle";
import Section from "../../components/(home)/explore-division/Section";
import Trend from "../../components/(home)/explore-division/Trend";
import User from "../../components/(home)/explore-division/user";
import Community from "../../components/(home)/explore-division/Community";
import type {
  CommunitySummary,
  SuggestedProfile,
  TrendTopic,
} from "../../types/social";
import style from "../../styles/pages/(gui)/(home).module.css";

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
          <Loading fallback={<p>Loading trends.</p>}>
            <Errored
              fallback={(_error, reset) => (
                <p>
                  Could not load trends.{" "}
                  <button type="button" onClick={reset}>
                    Try again
                  </button>
                </p>
              )}
            >
              <Show
                when={trending().length > 0}
                fallback={<p>No trends yet.</p>}
              >
                <ol>
                  <For each={trending()}>
                    {(topic) => <Trend topic={topic} />}
                  </For>
                </ol>
              </Show>
            </Errored>
          </Loading>
        </Section>
        <Section title="Users">
          <Loading fallback={<p>Loading suggested people.</p>}>
            <Errored
              fallback={(_error, reset) => (
                <p>
                  Could not load suggestions.{" "}
                  <button type="button" onClick={reset}>
                    Try again
                  </button>
                </p>
              )}
            >
              <Show
                when={suggested().length > 0}
                fallback={<p>No suggestions yet.</p>}
              >
                <ul>
                  <For each={suggested()}>
                    {(user) => <User user={user} />}
                  </For>
                </ul>
              </Show>
            </Errored>
          </Loading>
        </Section>
        <Section title="Community">
          <Loading fallback={<p>Loading communities.</p>}>
            <Errored
              fallback={(_error, reset) => (
                <p>
                  Could not load communities.{" "}
                  <button type="button" onClick={reset}>
                    Try again
                  </button>
                </p>
              )}
            >
              <Show
                when={communities().length > 0}
                fallback={<p>No communities yet.</p>}
              >
                <ul>
                  <For each={communities()}>
                    {(community) => <Community community={community} />}
                  </For>
                </ul>
              </Show>
            </Errored>
          </Loading>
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
