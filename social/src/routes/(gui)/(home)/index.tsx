import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  Match,
  Show,
  Switch,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { getFeed } from "../../../server/posts";
import type { FeedMode, PostCard } from "../../../types/social";
import Composer from "../../../components/(home)/Composer";
import FeedHeader from "../../../components/(home)/FeedHeader";
import FeedTabs from "../../../components/(home)/FeedTabs";
import Hero from "../../../components/(home)/Hero";
import Post from "../../../components/(home)/post/Post";
import { useAuth } from "../../../contexts/AuthContext";
import style from "../../../styles/pages/(gui)/(home)/index.module.css";

function FeedLoading(): JSX.Element {
  return (
    <section id={style.feedEmpty} aria-busy="true">
      <h2 id={style.feedEmptyTitle}>Loading posts.</h2>
    </section>
  );
}

function FeedError(props: { onRetry: () => void }): JSX.Element {
  return (
    <section id={style.feedEmpty} role="alert">
      <h2 id={style.feedEmptyTitle}>Could not load the feed</h2>
      <p id={style.feedEmptyText}>
        Check your connection and try again.{" "}
        <button type="button" onClick={() => props.onRetry()}>
          Try again
        </button>
      </p>
    </section>
  );
}

function FeedEmpty(props: { mode: FeedMode }): JSX.Element {
  return (
    <section id={style.feedEmpty}>
      <h2 id={style.feedEmptyTitle}>No posts yet</h2>
      <p id={style.feedEmptyText}>
        <Switch>
          <Match when={props.mode === "discover"}>
            The first posts will show up here.
          </Match>
          <Match when={props.mode === "following"}>
            Posts from the people you follow will show up here.
          </Match>
        </Switch>
      </p>
    </section>
  );
}

export default function Home(): JSX.Element {
  const { loggedIn, pending } = useAuth();
  const [tab, setTab] = createSignal<string>("Discover");
  const sessionReady = (): boolean => !pending() && loggedIn() !== undefined;
  const signedIn = (): boolean => sessionReady() && loggedIn() === true;
  const mode = (): FeedMode =>
    signedIn() && tab() === "Following" ? "following" : "discover";
  const feed = createMemo<PostCard[]>(() => getFeed(mode()));

  return (
    <div id={style.homePage}>
      <Show when={signedIn()}>
        <FeedHeader>
          <FeedTabs
            tabs={["Discover", "Following"]}
            value={tab()}
            onChange={setTab}
          />
        </FeedHeader>
        <Composer />
      </Show>
      <Show when={!signedIn()}>
        <Hero />
      </Show>
      <Loading fallback={<FeedLoading />}>
        <Errored fallback={(_error, reset) => <FeedError onRetry={reset} />}>
          <Show
            when={feed().length === 0}
            fallback={<PostList posts={feed()} />}
          >
            <FeedEmpty mode={mode()} />
          </Show>
        </Errored>
      </Loading>
    </div>
  );
}

function PostList(props: { posts: PostCard[] }): JSX.Element {
  return (
    <For each={props.posts}>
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
  );
}
