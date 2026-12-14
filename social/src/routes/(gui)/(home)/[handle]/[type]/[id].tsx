import { Title } from "@solidjs/meta";
import { revalidate, useNavigate, useParams } from "@solidjs/router";
import type { RouteDefinition } from "@solidjs/router";
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  onSettled,
  Show,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { getPostThread, recordView } from "../../../../../server/posts";
import type { PostCard, PostThreadPage } from "../../../../../types/social";
import { postPath } from "../../../../../lib/postPath";
import BackButton from "../../../../../components/(home)/BackButton";
import FeedHeader from "../../../../../components/(home)/FeedHeader";
import Composer from "../../../../../components/(home)/Composer";
import Post from "../../../../../components/(home)/post/Post";
import ThreadTrail from "../../../../../components/(home)/post/ThreadTrail";
import { useAuth } from "../../../../../contexts/AuthContext";
import style from "../../../../../styles/pages/(gui)/(home)/postThread.module.css";

export const route: RouteDefinition = {
  matchFilters: {
    handle: /^@.+$/,
    type: /^status$/,
  },
};

function ThreadLoading(): JSX.Element {
  return (
    <section id={style.postMissing} aria-busy="true">
      <h2 id={style.postMissingTitle}>Loading post.</h2>
    </section>
  );
}

function ThreadError(props: { onRetry: () => void }): JSX.Element {
  return (
    <section id={style.postMissing} role="alert">
      <h2 id={style.postMissingTitle}>Could not load this post</h2>
      <p id={style.postMissingText}>
        Check your connection and try again.{" "}
        <button type="button" onClick={() => props.onRetry()}>
          Try again
        </button>
      </p>
    </section>
  );
}

function ThreadMissing(): JSX.Element {
  const [missingHeading, setMissingHeading] =
    createSignal<HTMLHeadingElement>();

  onSettled((): void => {
    missingHeading()?.focus({ preventScroll: true });
  });

  return (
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
  );
}

interface ThreadBodyProps {
  data: PostThreadPage;
  onTitleFocus: () => void;
}

function ThreadBody(props: ThreadBodyProps): JSX.Element {
  const navigate = useNavigate();
  const { loggedIn } = useAuth();
  const [trail, setTrail] = createSignal<PostCard[]>(() => [props.data.post]);

  const currentTrailIndex = (): number =>
    trail().findIndex(
      (entry: PostCard): boolean => entry.id === props.data.post.id,
    );
  const trailDepth = (): number => Math.max(0, currentTrailIndex());

  const pageTitle = (): string =>
    `Post by @${props.data.post.handle}, ${props.data.post.time} · social`;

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
    const base: PostCard[] =
      currentIndex >= 0
        ? trail().slice(0, currentIndex + 1)
        : [props.data.post];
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

  createEffect(
    () => props.data.post.id,
    () => {
      const exists: boolean = trail().some(
        (entry: PostCard): boolean => entry.id === props.data.post.id,
      );
      if (!exists) {
        setTrail([props.data.post]);
      }
      window.scrollTo({ top: 0, behavior: "instant" });
      props.onTitleFocus();
    },
  );

  const handlePosted = (): void => {
    revalidate("socialPostThread");
  };

  return (
    <div id={style.threadChain}>
      <Title>{pageTitle()}</Title>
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
        id={props.data.post.id}
        type={props.data.post.type}
        name={props.data.post.name}
        handle={props.data.post.handle}
        time={props.data.post.time}
        avatar={props.data.post.avatar}
        text={props.data.post.text}
        media={props.data.post.media}
        views={props.data.post.views}
        repost={props.data.post.repost}
        like={props.data.post.like}
        liked={props.data.post.liked}
        save={props.data.post.save}
        saved={props.data.post.saved}
        reposted={props.data.post.reposted}
        edited={props.data.post.edited}
        permalink={false}
      />
      <section
        id={style.threadReplies}
        aria-label={`Replies to @${props.data.post.handle}`}
      >
        <h2 id={style.repliesTitle}>Replies</h2>
        <Show when={loggedIn() === true}>
          <Composer
            parentId={props.data.post.id}
            parentHandle={props.data.post.handle}
            placeholder="Reply"
            ariaLabel="Reply text"
            submitLabel="Reply"
            pendingLabel="Replying..."
            errorMessage="Could not publish your reply. Try again."
            onPosted={handlePosted}
          />
        </Show>
        <Show
          when={props.data.replies.length > 0}
          fallback={<p id={style.repliesEmpty}>No replies yet.</p>}
        >
          <For each={props.data.replies}>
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
                saved={reply.saved}
                reposted={reply.reposted}
                edited={reply.edited}
                onOpen={() => openReply(reply)}
              />
            )}
          </For>
        </Show>
      </section>
    </div>
  );
}

export default function PostPage(): JSX.Element {
  const params = useParams<{ handle: string; type: string; id: string }>();
  let threadTitle: HTMLHeadingElement | undefined;
  const page = createMemo<PostThreadPage | null>(() =>
    getPostThread(params.handle, params.type, params.id),
  );

  createEffect(
    () => `${params.handle}\u0000${params.type}\u0000${params.id}`,
    () => {
      void recordView(params.handle, params.type, params.id).catch(
        () => undefined,
      );
    },
  );

  const focusTitle = (): void => {
    threadTitle?.focus({ preventScroll: true });
  };

  return [
    <FeedHeader>
      <div id={style.threadHeaderRow}>
        <BackButton />
        <h1
          id={style.threadTitle}
          tabindex="-1"
          ref={(el: HTMLHeadingElement) => {
            threadTitle = el;
          }}
        >
          Post
        </h1>
      </div>
    </FeedHeader>,
    <Loading fallback={<ThreadLoading />}>
      <Errored
        fallback={(_error, reset) => <ThreadError onRetry={reset} />}
      >
        <Show when={page()} fallback={<ThreadMissing />}>
          {(data) => (
            <ThreadBody data={data()} onTitleFocus={focusTitle} />
          )}
        </Show>
      </Errored>
    </Loading>,
  ];
}
