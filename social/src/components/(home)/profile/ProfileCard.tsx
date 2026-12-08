import { createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { setFollow } from "../../../lib/demo";
import type { FollowResult, ProfileView } from "../../../types/social";
import Icon from "../../Icon";
import style from "../../../styles/components/(home)/profile/ProfileCard.module.css";

interface ProfileCardProps {
  user: ProfileView;
  complete?: boolean;
  own?: boolean;
}

const formatCount = (count: number): string =>
  count >= 1000
    ? `${(count / 1000).toFixed(1).replace(".0", "")}k`
    : String(count);

const websiteHref = (value: string): string =>
  /^https?:\/\//i.test(value) ? value : `https://${value}`;

const websiteLabel = (value: string): string =>
  value.replace(/^https?:\/\//i, "");

function pause(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    window.setTimeout(resolve, milliseconds);
  });
}

export default function ProfileCard(props: ProfileCardProps): JSX.Element {
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);

  const followLabel = (): string => {
    const action: string = props.user.isFollowing ? "Unfollow" : "Follow";
    return `${action} @${props.user.handle}`;
  };

  const handleFollow = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (pending() || props.own === true) {
      return;
    }
    setPending(true);
    setError(undefined);
    await pause(180);
    const result: FollowResult = setFollow(
      props.user.handle,
      props.user.isFollowing ? "unfollow" : "follow",
    );
    if (!result.ok) {
      setError(result.error);
    }
    setPending(false);
  };

  return (
    <div
      id={style.profileCard}
      class={props.complete ? style.completeCard : undefined}
    >
      <img id={style.avatar} src={props.user.avatar} alt={props.user.name} />
      <div id={style.actions}>
        <Show
          when={props.own === true}
          fallback={
            <form id={style.followForm} onSubmit={handleFollow}>
              <button
                type="submit"
                id={style.followButton}
                disabled={pending()}
                aria-busy={pending() ? "true" : "false"}
                aria-label={followLabel()}
              >
                {pending()
                  ? "Saving..."
                  : props.user.isFollowing
                    ? "Unfollow"
                    : "Follow"}
              </button>
            </form>
          }
        >
          <a href="/settings" id={style.followButton}>
            Edit profile
          </a>
        </Show>
        <button type="button" id={style.moreButton} aria-label="More options">
          <span id={style.moreIcon}><Icon name="more" /></span>
        </button>
      </div>
      <Show when={error() !== undefined}>
        <p id={style.followError} role="alert">
          {error()}
        </p>
      </Show>
      <div id={style.identity}>
        <h2>{props.user.name}</h2>
        <span>@{props.user.handle}</span>
      </div>
      <Show when={props.user.bio !== ""}>
        <p id={style.bio}>{props.user.bio}</p>
      </Show>
      <Show when={props.user.website !== ""}>
        <a
          id={style.website}
          href={websiteHref(props.user.website)}
          target="_blank"
          rel="noreferrer"
        >
          <span id={style.websiteIcon}><Icon name="link" /></span>
          {websiteLabel(props.user.website)}
        </a>
      </Show>
      <div id={style.counts}>
        <span>
          <strong>{formatCount(props.user.following)}</strong> Following
        </span>
        <span>
          <strong>{formatCount(props.user.followers)}</strong> Followers
        </span>
      </div>
    </div>
  );
}
