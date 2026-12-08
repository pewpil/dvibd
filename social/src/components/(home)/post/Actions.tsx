import { useNavigate } from "@solidjs/router";
import { createSignal, onCleanup } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  isPostLiked,
  isPostReposted,
  isPostSaved,
  setLike,
  toggleReposted,
  toggleSaved,
} from "../../../lib/demo";
import { useAuth } from "../../../contexts/AuthContext";
import type { LikeResult } from "../../../types/social";
import Icon from "../../Icon";
import style from "../../../styles/components/(home)/post/Actions.module.css";

interface ActionsProps {
  id: string;
  views: number;
  repost: number;
  like: number;
  liked: boolean;
  save: number;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    window.setTimeout(resolve, milliseconds);
  });
}

export default function Actions(props: ActionsProps): JSX.Element {
  const [likeBusy, setLikeBusy] = createSignal<boolean>(false);
  const [status, setStatus] = createSignal<string>("");
  const navigate = useNavigate();
  const { loggedIn } = useAuth();
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  const liked = (): boolean => isPostLiked(props.id);
  const saved = (): boolean => isPostSaved(props.id);
  const reposted = (): boolean => isPostReposted(props.id);
  const likeCount = (): number => props.like + (liked() ? 1 : 0);
  const saveCount = (): number => props.save + (saved() ? 1 : 0);
  const repostCount = (): number => props.repost + (reposted() ? 1 : 0);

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
      !loggedIn()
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
    if (!loggedIn()) {
      navigate("/login");
      return;
    }
    setLikeBusy(true);
    announce("");
    await pause(160);
    const result: LikeResult = setLike(
      props.id,
      liked() ? "unlike" : "like",
    );
    if (result.ok) {
      announce(result.liked ? "Post liked." : "Like removed.");
    } else {
      announce(result.error);
    }
    setLikeBusy(false);
  };

  const handleSave = (): void => {
    if (!loggedIn()) {
      navigate("/login");
      return;
    }
    const value: boolean = toggleSaved(props.id);
    announce(value ? "Post saved." : "Bookmark removed.");
  };

  const handleRepost = (): void => {
    if (!loggedIn()) {
      navigate("/login");
      return;
    }
    const value: boolean = toggleReposted(props.id);
    announce(value ? "Post reposted." : "Repost removed.");
  };

  return (
    <footer id={style.postActions}>
      <button
        type="button"
        aria-label={likeLabel()}
        title={!loggedIn() ? "Sign in to like posts" : undefined}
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
        class={reposted() ? style.activeRepost : undefined}
        onClick={handleRepost}
      >
        <span id={style.actionIcon}><Icon name="repost" /></span>
        <span>{repostCount()}</span>
      </button>
      <button
        type="button"
        aria-label="Save"
        aria-pressed={saved() ? "true" : "false"}
        class={saved() ? style.activeSave : undefined}
        onClick={handleSave}
      >
        <span id={style.actionIcon}><Icon name="save" /></span>
        <span>{saveCount()}</span>
      </button>
      <button type="button" aria-label="Share">
        <span id={style.actionIcon}><Icon name="share" /></span>
      </button>
      <span id={style.likeStatus} role="status">
        {status()}
      </span>
    </footer>
  );
}
