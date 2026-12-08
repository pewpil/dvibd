import { createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { createPost, createReply } from "../../lib/demo";
import { useAuth } from "../../contexts/AuthContext";
import Icon from "../Icon";
import { MAX_STAT_LENGTH, type CreatePostResult } from "../../types/social";
import style from "../../styles/components/(home)/Composer.module.css";

interface ComposerProps {
  parentId?: string;
  parentHandle?: string;
  placeholder?: string;
  ariaLabel?: string;
  submitLabel?: string;
  pendingLabel?: string;
  errorMessage?: string;
  successMessage?: string;
  onPosted?: () => void;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    window.setTimeout(resolve, milliseconds);
  });
}

export default function Composer(props: ComposerProps): JSX.Element {
  const { user } = useAuth();
  const [text, setText] = createSignal<string>("");
  const [posted, setPosted] = createSignal<boolean>(false);
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);

  const avatar = (): string => user()?.avatarUrl ?? "/profile-picture.svg";
  const name = (): string => user()?.displayName ?? user()?.username ?? "You";
  const placeholder = (): string => props.placeholder ?? "What's happening?";
  const ariaLabel = (): string => {
    const base: string = props.ariaLabel ?? "Post text";
    return props.parentHandle !== undefined
      ? `${base} to @${props.parentHandle}`
      : base;
  };
  const submitLabel = (): string => props.submitLabel ?? "Post";
  const pendingLabel = (): string => props.pendingLabel ?? "Posting...";
  const errorMessage = (): string =>
    props.errorMessage ?? "Could not publish your post. Try again.";
  const successText = (): string => {
    if (props.successMessage !== undefined) {
      return props.successMessage;
    }
    return props.parentId !== undefined ? "Reply posted." : "Post published.";
  };
  const canSubmit = (): boolean => text().trim().length > 0 && !pending();
  const idBase = (): string => `${style.composer}-${props.parentId ?? "composer"}`;
  const textId = (): string => `${idBase()}-text`;
  const countId = (): string => `${idBase()}-count`;
  const errorId = (): string => `${idBase()}-error`;
  const statusId = (): string => `${idBase()}-status`;
  const describedBy = (): string => {
    const ids: string[] = [countId()];
    if (error() !== undefined) {
      ids.push(errorId());
    }
    return ids.join(" ");
  };
  const statusText = (): string => {
    if (pending()) {
      return props.parentId !== undefined ? "Sending reply..." : "Publishing post...";
    }
    if (posted()) {
      return successText();
    }
    return "";
  };

  const handleInput = (
    event: InputEvent & { currentTarget: HTMLTextAreaElement; target: Element },
  ): void => {
    setText(event.currentTarget.value);
    setPosted(false);
    setError(undefined);
  };

  const handleSubmit = async (
    event: SubmitEvent & { currentTarget: HTMLFormElement; target: Element },
  ): Promise<void> => {
    event.preventDefault();
    if (!canSubmit()) {
      return;
    }
    const value: string = text().trim();
    setPending(true);
    setError(undefined);
    setPosted(false);
    await pause(220);
    let result: CreatePostResult;
    if (props.parentId !== undefined) {
      result = createReply(props.parentId, value);
    } else {
      result = createPost(value);
    }
    if (result.ok) {
      setText("");
      setPosted(true);
      props.onPosted?.();
    } else {
      setError(result.error || errorMessage());
    }
    setPending(false);
  };

  return (
    <form id={style.composer} onSubmit={handleSubmit}>
      <Show when={props.parentId !== undefined}>
        <input type="hidden" name="parentId" value={props.parentId ?? ""} />
      </Show>
      <img
        id={style.composerAvatar}
        src={avatar()}
        alt={`${name()} avatar`}
      />
      <div id={style.composerBody}>
        <textarea
          id={textId()}
          name="text"
          rows="2"
          maxlength={MAX_STAT_LENGTH}
          placeholder={placeholder()}
          aria-label={ariaLabel()}
          aria-invalid={error() !== undefined ? "true" : undefined}
          aria-describedby={describedBy()}
          value={text()}
          onInput={handleInput}
          readonly={pending() ? true : undefined}
        />
        <Show when={error() !== undefined}>
          <p id={errorId()} role="alert">
            {error()}
          </p>
        </Show>
        <footer id={style.composerFooter}>
          <button
            id={style.composerMedia}
            type="button"
            aria-label="Add image"
            title="Image attachments are coming soon"
            disabled
          >
            <span id={style.composerMediaIcon}><Icon name="image" /></span>
          </button>
          <div id={style.composerEnd}>
            <span id={countId()}>
              {text().length}/{MAX_STAT_LENGTH}
            </span>
            <button
              id={style.composerSubmit}
              type="submit"
              aria-disabled={!canSubmit() ? "true" : undefined}
              aria-busy={pending() ? "true" : "false"}
              aria-label={
                props.parentHandle !== undefined
                  ? `Reply to @${props.parentHandle}`
                  : undefined
              }
            >
              {pending() ? pendingLabel() : submitLabel()}
            </button>
          </div>
        </footer>
      </div>
      <p id={statusId()} role="status" aria-live="polite">
        {statusText()}
      </p>
    </form>
  );
}
