import { useNavigate } from "@solidjs/router";
import { createEffect, createSignal, onCleanup } from "solid-js";
import type { JSX } from "@solidjs/web";
import { setBookmark } from "../../../server/bookmarks";
import { setLike } from "../../../server/likes";
import { setRepost } from "../../../server/reposts";
import { useAuth } from "../../../contexts/AuthContext";
import type {
  BookmarkResult,
  LikeResult,
  RepostResult,
} from "../../../types/social";
import Icon from "../../Icon";
import style from "../../../styles/components/(home)/post/Actions.module.css";

interface ActionsProps {
  id: string;
  views: number;
  repost: number;
  like: number;
  liked: boolean;
  save: number;
  saved?: boolean;
  reposted?: boolean;
}

interface LikeOverride {
  liked: boolean;
  likes: number;
}

interface SaveOverride {
  saved: boolean;
  saves: number;
}

interface RepostOverride {
  reposted: boolean;
  reposts: number;
}

export default function Actions(props: ActionsProps): JSX.Element {
  const [likeBusy, setLikeBusy] = createSignal<boolean>(false);
  const [saveBusy, setSaveBusy] = createSignal<boolean>(false);
  const [repostBusy, setRepostBusy] = createSignal<boolean>(false);
  const [likeOverride, setLikeOverride] = createSignal<LikeOverride | null>(
    null,
  );
  const [saveOverride, setSaveOverride] = createSignal<SaveOverride | null>(
    null,
  );
  const [repostOverride, setRepostOverride] =
    createSignal<RepostOverride | null>(null);
  const [status, setStatus] = createSignal<string>("");
  const navigate = useNavigate();
  const { loggedIn } = useAuth();
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  const liked = (): boolean => likeOverride()?.liked ?? props.liked;
  const saved = (): boolean => saveOverride()?.saved ?? props.saved === true;
  const reposted = (): boolean =>
    repostOverride()?.reposted ?? props.reposted === true;
  const likeCount = (): number => likeOverride()?.likes ?? props.like;
  const saveCount = (): number => saveOverride()?.saves ?? props.save;
  const repostCount = (): number => repostOverride()?.reposts ?? props.repost;

  createEffect(
    () => `${props.like}:${String(props.liked)}`,
    () => {
      setLikeOverride(null);
    },
  );

  createEffect(
    () => `${props.save}:${String(props.saved)}`,
    () => {
      setSaveOverride(null);
    },
  );

  createEffect(
    () => `${props.repost}:${String(props.reposted)}`,
    () => {
      setRepostOverride(null);
    },
  );

  const announce = (value: string): void => {
    if (statusTimer !== undefined) {
      clearTimeout(statusTimer);
      statusTimer = undefined;
    }
    setStatus(value);
    if (value !== "") {
      statusTimer = setTimeout((): void => {
        setStatus("");
      }, 8000);
    }
  };

  onCleanup((): void => {
    if (statusTimer !== undefined) {
      clearTimeout(statusTimer);
    }
  });

  const likeLabel = (): string => {
    const action: string =
      loggedIn() === false
        ? "Sign in to like posts"
        : liked()
          ? "Unlike post"
          : "Like post";
    return `${action}, ${likeCount()} ${likeCount() === 1 ? "like" : "likes"}`;
  };

  const toggleLike = async (): Promise<void> => {
    if (likeBusy()) {
      return;
    }
    if (loggedIn() !== true) {
      if (loggedIn() === false) {
        navigate("/login");
      }
      return;
    }
    const next: boolean = !liked();
    setLikeOverride({
      liked: next,
      likes: Math.max(0, likeCount() + (next ? 1 : -1)),
    });
    setLikeBusy(true);
    announce(next ? "Liking post." : "Removing like.");
    try {
      const result: LikeResult = await setLike(
        props.id,
        next ? "like" : "unlike",
      );
      if (result.ok) {
        setLikeOverride({ liked: result.liked, likes: result.likes });
        announce(result.liked ? "Post liked." : "Like removed.");
      } else {
        setLikeOverride(null);
        announce(result.error);
      }
    } catch {
      setLikeOverride(null);
      announce("Could not update your like. Try again.");
    } finally {
      setLikeBusy(false);
    }
  };

  const toggleSave = async (): Promise<void> => {
    if (saveBusy()) {
      return;
    }
    if (loggedIn() !== true) {
      if (loggedIn() === false) {
        navigate("/login");
      }
      return;
    }
    const next: boolean = !saved();
    setSaveOverride({
      saved: next,
      saves: Math.max(0, saveCount() + (next ? 1 : -1)),
    });
    setSaveBusy(true);
    announce(next ? "Saving post." : "Removing bookmark.");
    try {
      const result: BookmarkResult = await setBookmark(
        props.id,
        next ? "save" : "unsave",
      );
      if (result.ok) {
        setSaveOverride({ saved: result.saved, saves: result.saves });
        announce(result.saved ? "Post saved." : "Bookmark removed.");
      } else {
        setSaveOverride(null);
        announce(result.error);
      }
    } catch {
      setSaveOverride(null);
      announce("Could not save this post. Try again.");
    } finally {
      setSaveBusy(false);
    }
  };

  const toggleRepost = async (): Promise<void> => {
    if (repostBusy()) {
      return;
    }
    if (loggedIn() !== true) {
      if (loggedIn() === false) {
        navigate("/login");
      }
      return;
    }
    const next: boolean = !reposted();
    setRepostOverride({
      reposted: next,
      reposts: Math.max(0, repostCount() + (next ? 1 : -1)),
    });
    setRepostBusy(true);
    announce(next ? "Reposting post." : "Removing repost.");
    try {
      const result: RepostResult = await setRepost(
        props.id,
        next ? "repost" : "unrepost",
      );
      if (result.ok) {
        setRepostOverride({
          reposted: result.reposted,
          reposts: result.reposts,
        });
        announce(result.reposted ? "Post reposted." : "Repost removed.");
      } else {
        setRepostOverride(null);
        announce(result.error);
      }
    } catch {
      setRepostOverride(null);
      announce("Could not repost this post. Try again.");
    } finally {
      setRepostBusy(false);
    }
  };

  const sharePost = (): void => {
    if (loggedIn() === false) {
      navigate("/login");
    }
  };

  return (
    <footer id={style.postActions}>
      <button
        type="button"
        aria-label={likeLabel()}
        title={loggedIn() === false ? "Sign in to like posts" : undefined}
        aria-pressed={liked() ? "true" : "false"}
        aria-busy={likeBusy() ? "true" : "false"}
        aria-disabled={likeBusy() ? "true" : undefined}
        class={liked() ? style.activeLike : undefined}
        onClick={() => void toggleLike()}
      >
        <span id={style.actionIcon}><Icon name="like" /></span>
        <span id={style.likeCount}>{likeCount()}</span>
      </button>
      <span id={style.postViews}>
        <span id={style.viewIcon} aria-hidden="true"><Icon name="view" /></span>
        <span>{props.views}</span>
        <span id={style.viewsSrOnly}>
          {" "}
          {props.views === 1 ? "view" : "views"}
        </span>
      </span>
      <button
        type="button"
        aria-label="Repost"
        aria-pressed={reposted() ? "true" : "false"}
        aria-busy={repostBusy() ? "true" : "false"}
        aria-disabled={repostBusy() ? "true" : undefined}
        class={reposted() ? style.activeRepost : undefined}
        onClick={() => void toggleRepost()}
      >
        <span id={style.actionIcon}><Icon name="repost" /></span>
        <span>{repostCount()}</span>
      </button>
      <button
        type="button"
        aria-label="Save"
        aria-pressed={saved() ? "true" : "false"}
        aria-busy={saveBusy() ? "true" : "false"}
        aria-disabled={saveBusy() ? "true" : undefined}
        class={saved() ? style.activeSave : undefined}
        onClick={() => void toggleSave()}
      >
        <span id={style.actionIcon}><Icon name="save" /></span>
        <span>{saveCount()}</span>
      </button>
      <button type="button" aria-label="Share" onClick={sharePost}>
        <span id={style.actionIcon}><Icon name="share" /></span>
      </button>
      <span id={style.likeStatus} role="status">
        {status()}
      </span>
    </footer>
  );
}
