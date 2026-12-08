import { createMemo, For } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  getCommunities,
  getHappenings,
  getSuggestedProfiles,
  getTagNames,
  getTrending,
  getFeed,
} from "../../lib/demo";
import type {
  CommunitySummary,
  HappeningSummary,
  PostCard,
  SuggestedProfile,
  TrendTopic,
} from "../../types/social";
import FeedHeader from "../../components/(home)/FeedHeader";
import Card from "../../components/(home)/explore/Card";
import Community from "../../components/(home)/explore-division/Community";
import ExploreHeader from "../../components/(home)/explore/ExploreHeader";
import Section from "../../components/(home)/explore/Section";
import Post from "../../components/(home)/post/Post";
import Trend from "../../components/(home)/explore-division/Trend";
import User from "../../components/(home)/explore-division/user";
import WhatsHappening from "../../components/(home)/explore/WhatsHappening";
import style from "../../styles/pages/(home)/explore.module.css";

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
    <FeedHeader>
      <ExploreHeader tags={tags()} />
    </FeedHeader>,
    <div id={style.exploreBody}>
      <Section title="Trending">
        <Card>
          <ol>
            <For each={trending()}>
              {(topic) => <Trend topic={topic} />}
            </For>
          </ol>
        </Card>
      </Section>
      <Section title="What's happening">
        <Card>
          <For each={happenings()}>
            {(event) => <WhatsHappening event={event} />}
          </For>
        </Card>
      </Section>
      <Section title="Who to follow">
        <Card>
          <ul>
            <For each={suggested()}>
              {(user) => <User user={user} />}
            </For>
          </ul>
        </Card>
      </Section>
      <Section title="Where to belong">
        <Card>
          <ul>
            <For each={communities()}>
              {(community) => <Community community={community} />}
            </For>
          </ul>
        </Card>
      </Section>
      <Section title="Discover">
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
              edited={post.edited}
            />
          )}
        </For>
      </Section>
    </div>,
  ];
}
