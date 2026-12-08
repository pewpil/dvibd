import { createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { setFollow } from "../../../lib/demo";
import type { FollowResult, SuggestedProfile } from "../../../types/social";
import style from "../../../styles/components/(home)/explore-division/user.module.css";

interface UserProps {
  user: SuggestedProfile;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    window.setTimeout(resolve, milliseconds);
  });
}

export default function User(props: UserProps): JSX.Element {
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [following, setFollowing] = createSignal<boolean>(false);

  const handleFollow = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (pending() || following()) {
      return;
    }
    setPending(true);
    setError(undefined);
    await pause(160);
    const result: FollowResult = setFollow(props.user.handle, "follow");
    if (result.ok) {
      setFollowing(result.following);
    } else {
      setError(result.error);
    }
    setPending(false);
  };

  return (
    <li id={style.userItem}>
      <img src="/profile-picture.svg" alt={`${props.user.name} avatar`} />
      <div>
        <p>{props.user.name}</p>
        <p>@{props.user.handle}</p>
      </div>
      <form id={style.userFollowForm} onSubmit={handleFollow}>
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
