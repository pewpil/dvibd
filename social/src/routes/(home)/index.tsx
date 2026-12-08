import { createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { getFeed } from "../../lib/demo";
import type { FeedMode, PostCard } from "../../types/social";
import Composer from "../../components/(home)/Composer";
import FeedHeader from "../../components/(home)/FeedHeader";
import FeedTabs from "../../components/(home)/FeedTabs";
import Hero from "../../components/(home)/Hero";
import Post from "../../components/(home)/post/Post";
import { useAuth } from "../../contexts/AuthContext";
import style from "../../styles/pages/(home)/index.module.css";

export default function Home(): JSX.Element {
  const { loggedIn } = useAuth();
  const [tab, setTab] = createSignal<string>("Discover");
  const mode = (): FeedMode => (tab() === "Following" ? "following" : "discover");
  const feed = createMemo<PostCard[]>(() => getFeed(mode()));

  return (
    <div id={style.homePage}>
      <Show when={loggedIn()}>
        <FeedHeader>
          <FeedTabs
            tabs={["Discover", "Following"]}
            value={tab()}
            onChange={setTab}
          />
        </FeedHeader>
        <Composer />
      </Show>
      <Show when={!loggedIn()}>
        <Hero />
      </Show>
      <Show when={feed().length === 0}>
        <section id={style.feedEmpty}>
          <h2 id={style.feedEmptyTitle}>No posts yet</h2>
          <p id={style.feedEmptyText}>
            Posts from the people you follow will show up here.
          </p>
        </section>
      </Show>
      <For each={feed()}>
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
    </div>
  );
}
