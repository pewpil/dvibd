import { createMemo, Errored, For, Loading, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  getCommunities,
  getHappenings,
  getSuggestedProfiles,
  getTagNames,
  getTrending,
} from "../../../server/discover";
import { getFeed } from "../../../server/posts";
import type {
  CommunitySummary,
  HappeningSummary,
  PostCard,
  SuggestedProfile,
  TrendTopic,
} from "../../../types/social";
import FeedHeader from "../../../components/(home)/FeedHeader";
import Card from "../../../components/(home)/explore/Card";
import Community from "../../../components/(home)/explore-division/Community";
import ExploreHeader from "../../../components/(home)/explore/ExploreHeader";
import Section from "../../../components/(home)/explore/Section";
import Post from "../../../components/(home)/post/Post";
import Trend from "../../../components/(home)/explore-division/Trend";
import User from "../../../components/(home)/explore-division/user";
import WhatsHappening from "../../../components/(home)/explore/WhatsHappening";
import style from "../../../styles/pages/(gui)/(home)/explore.module.css";

function ExploreLoading(): JSX.Element {
  return (
    <div id={style.exploreBody} aria-busy="true">
      <p>Loading Explore.</p>
    </div>
  );
}

function ExploreError(props: { onRetry: () => void }): JSX.Element {
  return (
    <div id={style.exploreBody} role="alert">
      <p>
        Could not load Explore. Check your connection and try again.{" "}
        <button type="button" onClick={() => props.onRetry()}>
          Try again
        </button>
      </p>
    </div>
  );
}

export default function Explore(): JSX.Element {
  const trending = createMemo<TrendTopic[]>(() => getTrending());
  const happenings = createMemo<HappeningSummary[]>(() => getHappenings());
  const suggested = createMemo<SuggestedProfile[]>(() =>
    getSuggestedProfiles(),
  );
  const communities = createMemo<CommunitySummary[]>(() => getCommunities());
  const tags = createMemo<string[]>(() => getTagNames());
  const posts = createMemo<PostCard[]>(() => getFeed("discover"));

  return [
    <Loading
      fallback={
        <FeedHeader>
          <ExploreHeader tags={[]} />
        </FeedHeader>
      }
    >
      <FeedHeader>
        <ExploreHeader tags={tags()} />
      </FeedHeader>
    </Loading>,
    <Loading fallback={<ExploreLoading />}>
      <Errored fallback={(_error, reset) => <ExploreError onRetry={reset} />}>
        <div id={style.exploreBody}>
          <Section title="Trending">
            <Card>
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
            </Card>
          </Section>
          <Section title="What's happening">
            <Card>
              <Show
                when={happenings().length > 0}
                fallback={<p>Nothing is happening yet.</p>}
              >
                <For each={happenings()}>
                  {(event) => <WhatsHappening event={event} />}
                </For>
              </Show>
            </Card>
          </Section>
          <Section title="Who to follow">
            <Card>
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
            </Card>
          </Section>
          <Section title="Where to belong">
            <Card>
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
            </Card>
          </Section>
          <Section title="Discover">
            <Show
              when={posts().length > 0}
              fallback={<p>No posts yet.</p>}
            >
              <For each={posts()}>
                {(post) => (
                  <Post
                    id={post.id}
                    type={post.type}
                    name={post.name}
                    handle={post.handle}
                    time={post.time}
                    avatar={post.avatar}
                    text={post.text}
                    media={post.media}
                    views={post.views}
                    repost={post.repost}
                    like={post.like}
                    liked={post.liked}
                    save={post.save}
                    saved={post.saved}
                    reposted={post.reposted}
                    edited={post.edited}
                  />
                )}
              </For>
            </Show>
          </Section>
        </div>
      </Errored>
    </Loading>,
  ];
}
