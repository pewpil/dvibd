import { createEffect, createSignal, Show } from "solid-js";
import { useSubmissions } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { setFollow } from "../../../server/follows";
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

function formField(input: unknown, name: string): string | undefined {
  const candidate: unknown = Array.isArray(input) ? input[0] : input;
  if (candidate instanceof FormData) {
    const value: FormDataEntryValue | null = candidate.get(name);
    return typeof value === "string" ? value : undefined;
  }
  if (candidate instanceof URLSearchParams) {
    return candidate.get(name) ?? undefined;
  }
  return undefined;
}

export default function ProfileCard(props: ProfileCardProps): JSX.Element {
  const submissions = useSubmissions(
    setFollow,
    (input) => formField(input, "handle") === props.user.handle,
  );
  let baseline: number = -1;
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [followingOverride, setFollowingOverride] = createSignal<
    boolean | null
  >(null);

  const following = (): boolean =>
    followingOverride() ?? props.user.isFollowing;

  createEffect(
    () => props.user.isFollowing,
    () => {
      setFollowingOverride(null);
    },
  );

  const followLabel = (): string => {
    const action: string = following() ? "Unfollow" : "Follow";
    return `${action} @${props.user.handle}`;
  };

  const followError = (): string => {
    const action: string = following() ? "unfollow" : "follow";
    return `Could not ${action} @${props.user.handle}. Try again.`;
  };

  const handleSubmit = (): void => {
    if (pending() || props.own === true) {
      return;
    }
    baseline = submissions.length;
    setPending(true);
    setError(undefined);
  };

  createEffect(
    () => submissions.length,
    (length: number) => {
      if (baseline < 0 || length <= baseline) {
        return;
      }
      const record = submissions[length - 1];
      if (record === undefined) {
        return;
      }
      baseline = -1;
      setPending(false);
      const result: FollowResult | undefined = record.result;
      if (record.error !== undefined || result === undefined) {
        setError(followError());
        return;
      }
      if (result.ok) {
        setFollowingOverride(result.following);
      } else {
        setError(result.error);
      }
    },
  );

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
            <form
              id={style.followForm}
              action={setFollow}
              method="post"
              onSubmit={handleSubmit}
            >
              <input type="hidden" name="handle" value={props.user.handle} />
              <input
                type="hidden"
                name="intent"
                value={following() ? "unfollow" : "follow"}
              />
              <button
                type="submit"
                id={style.followButton}
                disabled={pending()}
                aria-busy={pending() ? "true" : "false"}
                aria-label={followLabel()}
              >
                {pending()
                  ? "Saving..."
                  : following()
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
