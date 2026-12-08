import { Title } from "@solidjs/meta";
import { useNavigate, useParams } from "@solidjs/router";
import type { RouteDefinition } from "@solidjs/router";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { getPostThread } from "../../../../lib/demo";
import type { PostCard, PostThreadPage } from "../../../../types/social";
import { postPath } from "../../../../lib/postPath";
import BackButton from "../../../../components/(home)/BackButton";
import FeedHeader from "../../../../components/(home)/FeedHeader";
import Composer from "../../../../components/(home)/Composer";
import Post from "../../../../components/(home)/post/Post";
import ThreadTrail from "../../../../components/(home)/post/ThreadTrail";
import { useAuth } from "../../../../contexts/AuthContext";
import style from "../../../../styles/pages/(home)/postThread.module.css";

export const route: RouteDefinition = {
  matchFilters: {
    handle: /^@.+$/,
    type: /^status$/,
  },
};

export default function PostPage(): JSX.Element {
  const params = useParams<{ handle: string; type: string; id: string }>();
  const navigate = useNavigate();
  const { loggedIn } = useAuth();
  let threadTitle: HTMLHeadingElement | undefined;
  const [missingHeading, setMissingHeading] =
    createSignal<HTMLHeadingElement>();
  const [trail, setTrail] = createSignal<PostCard[]>([]);
  const page = createMemo<PostThreadPage | null>(() =>
    getPostThread(params.handle, params.type, params.id),
  );

  const currentTrailIndex = (): number =>
    trail().findIndex((entry: PostCard): boolean => entry.id === params.id);
  const trailDepth = (): number => Math.max(0, currentTrailIndex());

  const pageTitle = (): string => {
    const data: PostThreadPage | null = page();
    if (data === null) {
      return "Post not found · social";
    }
    return `Post by @${data.post.handle}, ${data.post.time} · social`;
  };

  const openReply = (reply: PostCard): boolean => {
    if (reply.type !== "stat") {
      return false;
    }
    const existing: number = trail().findIndex(
      (entry: PostCard): boolean => entry.id === reply.id,
    );
    if (existing !== -1) {
      navigate(postPath(reply));
      return true;
    }
    const currentIndex: number = currentTrailIndex();
    const currentPost: PostCard | undefined = page()?.post;
    const base: PostCard[] =
      currentIndex >= 0
        ? trail().slice(0, currentIndex + 1)
        : currentPost !== undefined
          ? [currentPost]
          : [];
    setTrail([...base, reply]);
    navigate(postPath(reply));
    return true;
  };

  const goToTrail = (index: number): void => {
    const entry: PostCard | undefined = trail()[index];
    if (entry === undefined) {
      return;
    }
    navigate(postPath(entry));
  };

  onSettled((): void => {
    threadTitle?.focus({ preventScroll: true });
  });

  createEffect(
    () => page()?.post.id,
    (postId: string | undefined) => {
      if (postId === undefined) {
        return;
      }
      const data: PostThreadPage | null = page();
      if (data === null) {
        return;
      }
      if (currentTrailIndex() === -1) {
        setTrail([data.post]);
      }
      window.scrollTo({ top: 0, behavior: "instant" });
      threadTitle?.focus({ preventScroll: true });
    },
  );

  createEffect(
    () => page() === null,
    (missing: boolean) => {
      if (!missing) {
        return;
      }
      queueMicrotask((): void => {
        missingHeading()?.focus({ preventScroll: true });
      });
    },
  );

  return [
    <Title>{pageTitle()}</Title>,
    <FeedHeader>
      <div id={style.threadHeaderRow}>
        <BackButton />
        <h1 id={style.threadTitle} tabindex="-1" ref={threadTitle}>
          Post
        </h1>
      </div>
    </FeedHeader>,
    <Show when={page() === null}>
      <section id={style.postMissing}>
        <h2 id={style.postMissingTitle} tabindex="-1" ref={setMissingHeading}>
          This post doesn't exist
        </h2>
        <p id={style.postMissingText}>
          The link may be broken, or the post may have been removed.
        </p>
        <a id={style.postMissingLink} href="/">
          Back to home
        </a>
      </section>
    </Show>,
    <Show when={page()}>
      {(data) => (
        <div id={style.threadChain}>
          <Show when={trailDepth() > 0}>
            <div id={style.threadRail} aria-hidden="true" />
          </Show>
          <Show when={trailDepth() > 0}>
            <ThreadTrail
              entries={trail().slice(0, trailDepth())}
              onSelect={goToTrail}
            />
          </Show>
          <Post
            id={data().post.id}
            type={data().post.type}
            name={data().post.name}
            handle={data().post.handle}
            time={data().post.time}
            avatar={data().post.avatar}
            text={data().post.text}
            media={data().post.media}
            views={data().post.views}
            repost={data().post.repost}
            like={data().post.like}
            liked={data().post.liked}
            save={data().post.save}
            edited={data().post.edited}
            permalink={false}
          />
          <section
            id={style.threadReplies}
            aria-label={`Replies to @${data().post.handle}`}
          >
            <h2 id={style.repliesTitle}>Replies</h2>
            <Show when={loggedIn()}>
              <Composer
                parentId={data().post.id}
                parentHandle={data().post.handle}
                placeholder="Reply"
                ariaLabel="Reply text"
                submitLabel="Reply"
                pendingLabel="Replying..."
                errorMessage="Could not publish your reply. Try again."
              />
            </Show>
            <Show
              when={data().replies.length > 0}
              fallback={<p id={style.repliesEmpty}>No replies yet.</p>}
            >
              <For each={data().replies}>
                {(reply) => (
                  <Post
                    id={reply.id}
                    type={reply.type}
                    name={reply.name}
                    handle={reply.handle}
                    time={reply.time}
                    avatar={reply.avatar}
                    text={reply.text}
                    media={reply.media}
                    views={reply.views}
                    repost={reply.repost}
                    like={reply.like}
                    liked={reply.liked}
                    save={reply.save}
                    edited={reply.edited}
                    onOpen={() => openReply(reply)}
                  />
                )}
              </For>
            </Show>
          </section>
        </div>
      )}
    </Show>,
  ];
}
