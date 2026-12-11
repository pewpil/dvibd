import { createEffect, createSignal, Show } from "solid-js";
import { useSubmissions } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { setFollow } from "../../../server/follows";
import type { FollowResult, SuggestedProfile } from "../../../types/social";
import style from "../../../styles/components/(home)/explore-division/user.module.css";

interface UserProps {
  user: SuggestedProfile;
}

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

export default function User(props: UserProps): JSX.Element {
  const submissions = useSubmissions(
    setFollow,
    (input) => formField(input, "handle") === props.user.handle,
  );
  let baseline: number = -1;
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [following, setFollowing] = createSignal<boolean>(
    () => props.user.isFollowing === true,
  );

  createEffect(
    () => props.user.isFollowing,
    () => {
      setFollowing(props.user.isFollowing === true);
    },
  );

  const handleSubmit = (): void => {
    if (pending() || following()) {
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
        setError(`Could not follow @${props.user.handle}. Try again.`);
        return;
      }
      if (result.ok) {
        setFollowing(result.following);
      } else {
        setError(result.error);
      }
    },
  );

  return (
    <li id={style.userItem}>
      <img src="/profile-picture.svg" alt={`${props.user.name} avatar`} />
      <div>
        <p>{props.user.name}</p>
        <p>@{props.user.handle}</p>
      </div>
      <form
        id={style.userFollowForm}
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
          disabled={pending() || following()}
          aria-busy={pending() ? "true" : "false"}
          aria-label={`Follow @${props.user.handle}`}
        >
          {following() ? "Following" : pending() ? "Following..." : "Follow"}
        </button>
        <Show when={error() !== undefined}>
          <p id={style.userFollowError} role="alert">
            {error()}
          </p>
        </Show>
      </form>
    </li>
  );
}
