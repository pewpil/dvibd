import {
  createEffect,
  createMemo,
  createSignal,
  Show,
} from "solid-js";
import { useSubmissions } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createPost, createReply } from "../../server/posts";
import { useAuth } from "../../contexts/AuthContext";
import Icon from "../Icon";
import {
  MAX_STAT_LENGTH,
  type CreatePostResult,
} from "../../types/social";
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

export default function Composer(props: ComposerProps): JSX.Element {
  const { user } = useAuth();
  const parentId = createMemo<string | undefined>(() => props.parentId);
  const submitAction = createMemo<typeof createPost>(() =>
    parentId() === undefined ? createPost : createReply,
  );
  const rootSubmissions = useSubmissions(createPost);
  const replySubmissions = useSubmissions(createReply);
  let baseline: number = -1;
  let lastRecord: { clear: () => void } | undefined;
  const [text, setText] = createSignal<string>("");
  const [posted, setPosted] = createSignal<boolean>(false);
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);

  const submissions = (): typeof rootSubmissions =>
    parentId() === undefined ? rootSubmissions : replySubmissions;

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
    return parentId() !== undefined ? "Reply posted." : "Post published.";
  };
  const canSubmit = (): boolean => text().trim().length > 0 && !pending();
  const idBase = (): string =>
    `${style.composer}-${parentId() ?? "composer"}`;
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
      return parentId() !== undefined
        ? "Sending reply..."
        : "Posting your post.";
    }
    if (posted()) {
      return successText();
    }
    return "";
  };

  const clearSubmission = (): void => {
    lastRecord?.clear();
    lastRecord = undefined;
  };

  const handleInput = (
    event: InputEvent & { currentTarget: HTMLTextAreaElement; target: Element },
  ): void => {
    setText(event.currentTarget.value);
    setPosted(false);
    setError(undefined);
    clearSubmission();
  };

  const handleSubmit = (
    event: SubmitEvent & { currentTarget: HTMLFormElement; target: Element },
  ): void => {
    if (!canSubmit()) {
      event.preventDefault();
      return;
    }
    baseline = submissions().length;
    setPending(true);
    setError(undefined);
    setPosted(false);
  };

  createEffect(
    () => submissions().length,
    (length: number) => {
      if (baseline < 0 || length <= baseline) {
        return;
      }
      const record = submissions()[length - 1];
      if (record === undefined) {
        return;
      }
      baseline = -1;
      lastRecord = record;
      setPending(false);
      const result: CreatePostResult | undefined = record.result;
      if (record.error !== undefined || result === undefined) {
        setError(errorMessage());
        return;
      }
      if (result.ok) {
        setText("");
        setPosted(true);
        props.onPosted?.();
      } else {
        setError(result.error || errorMessage());
      }
    },
  );

  return (
    <form
      id={style.composer}
      action={submitAction()}
      method="post"
      onSubmit={handleSubmit}
    >
      <Show when={parentId() !== undefined}>
        <input type="hidden" name="parentId" value={parentId() ?? ""} />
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
