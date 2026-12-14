import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { getBookmarks } from "../../../server/posts";
import type { PostCard } from "../../../types/social";
import FeedHeader from "../../../components/(home)/FeedHeader";
import BookmarksHeader from "../../../components/(home)/BookmarksHeader";
import Post from "../../../components/(home)/post/Post";
import style from "../../../styles/pages/(gui)/(home)/bookmarks.module.css";

interface BookmarksStateAction {
  label: string;
  run: () => void;
}

function BookmarksState(props: {
  title: string;
  text?: string;
  action?: BookmarksStateAction;
  alert?: boolean;
  busy?: boolean;
}): JSX.Element {
  return (
    <section
      id={style.noBookmarks}
      aria-busy={props.busy === true ? "true" : undefined}
      role={props.alert === true ? "alert" : undefined}
    >
      <h2 id={style.noBookmarksTitle}>{props.title}</h2>
      <Show when={props.text !== undefined}>
        <p id={style.noBookmarksText}>
          {props.text}
          <Show when={props.action}>
            {(action) => (
              <>
                {" "}
                <button type="button" onClick={() => action().run()}>
                  {action().label}
                </button>
              </>
            )}
          </Show>
        </p>
      </Show>
    </section>
  );
}

export default function Bookmarks(): JSX.Element {
  const [tab, setTab] = createSignal<"stat" | "article">("stat");
  const [query, setQuery] = createSignal<string>("");
  const bookmarks = createMemo<PostCard[]>(() => getBookmarks());

  const visible = createMemo<PostCard[]>(() =>
    bookmarks().filter(
      (post: PostCard): boolean =>
        post.type === tab() &&
        (query() === "" ||
          post.text.toLowerCase().includes(query().toLowerCase())),
    ),
  );

  return [
    <FeedHeader>
      <BookmarksHeader
        tab={tab()}
        onTab={setTab}
        query={query()}
        onQuery={setQuery}
      />
    </FeedHeader>,
    <Loading
      fallback={<BookmarksState title="Loading bookmarks." busy />}
    >
      <Errored
        fallback={(_error, reset) => (
          <BookmarksState
            title="Could not load bookmarks"
            text="Check your connection and try again."
            action={{ label: "Try again", run: reset }}
            alert
          />
        )}
      >
        <Show
          when={visible().length > 0}
          fallback={
            <BookmarksState
              title={query() === "" ? "No bookmarks yet" : "No results found"}
              text={
                query() === ""
                  ? "Stats and articles you save will be kept here for later."
                  : "No bookmarks match your search."
              }
              action={
                query() === ""
                  ? undefined
                  : { label: "Clear search", run: () => setQuery("") }
              }
            />
          }
        >
          <For each={visible()}>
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
      </Errored>
    </Loading>,
  ];
}
