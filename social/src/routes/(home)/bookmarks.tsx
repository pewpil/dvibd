import { createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { getBookmarks } from "../../lib/demo";
import type { PostCard } from "../../types/social";
import FeedHeader from "../../components/(home)/FeedHeader";
import BookmarksHeader from "../../components/(home)/BookmarksHeader";
import Post from "../../components/(home)/post/Post";
import style from "../../styles/pages/(home)/bookmarks.module.css";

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
    <Show
      when={visible().length > 0}
      fallback={
        <section id={style.noBookmarks}>
          <h2 id={style.noBookmarksTitle}>
            {query() === "" ? "No bookmarks yet" : "No results found"}
          </h2>
          <p id={style.noBookmarksText}>
            {query() === ""
              ? "Stats and articles you save will be kept here for later."
              : "No bookmarks match your search."}
          </p>
        </section>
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
            edited={post.edited}
          />
        )}
      </For>
    </Show>,
  ];
}
