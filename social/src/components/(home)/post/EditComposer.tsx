import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { useSubmissions } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { updatePostText } from "../../../server/posts";
import { MAX_STAT_LENGTH, type PostEditResult } from "../../../types/social";
import style from "../../../styles/components/(home)/post/EditComposer.module.css";

interface EditComposerProps {
  postId: string;
  initialText: string;
  onClose: () => void;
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

export default function EditComposer(props: EditComposerProps): JSX.Element {
  let textarea: HTMLTextAreaElement | undefined;
  const submissions = useSubmissions(
    updatePostText,
    (input) => formField(input, "postId") === props.postId,
  );
  let baseline: number = -1;
  let lastRecord: { clear: () => void } | undefined;
  const [text, setText] = createSignal<string>(props.initialText);
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);
  const idBase = (): string => `${style.editComposer}-${props.postId}`;
  const textId = (): string => `${idBase()}-text`;
  const countId = (): string => `${idBase()}-count`;
  const errorId = (): string => `${idBase()}-error`;
  const canSubmit = (): boolean => text().trim().length > 0 && !pending();
  const describedBy = (): string => {
    const ids: string[] = [countId()];
    if (error() !== undefined) {
      ids.push(errorId());
    }
    return ids.join(" ");
  };

  const clearSubmission = (): void => {
    lastRecord?.clear();
    lastRecord = undefined;
  };

  const handleInput = (
    event: InputEvent & { currentTarget: HTMLTextAreaElement; target: Element },
  ): void => {
    setText(event.currentTarget.value);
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
      lastRecord = record;
      setPending(false);
      const result: PostEditResult | undefined = record.result;
      if (record.error !== undefined || result === undefined) {
        setError("Could not save your changes. Try again.");
        return;
      }
      if (result.ok) {
        props.onClose();
      } else {
        setError(result.error);
      }
    },
  );

  const handleCancel = (): void => {
    setError(undefined);
    clearSubmission();
    props.onClose();
  };

  onSettled((): void => {
    textarea?.focus();
  });

  return (
    <form
      id={style.editComposer}
      action={updatePostText}
      method="post"
      onSubmit={handleSubmit}
    >
      <input type="hidden" name="postId" value={props.postId} />
      <textarea
        ref={textarea}
        id={textId()}
        name="text"
        rows="3"
        maxlength={MAX_STAT_LENGTH}
        aria-label="Edit post text"
        aria-invalid={error() !== undefined ? "true" : undefined}
        aria-describedby={describedBy()}
        value={text()}
        onInput={handleInput}
        readonly={pending() ? true : undefined}
      />
      <Show when={error() !== undefined}>
        <p id={errorId()} role="alert" aria-live="assertive">
          {error()}
        </p>
      </Show>
      <footer id={style.editFooter}>
        <span id={countId()}>
          {text().length}/{MAX_STAT_LENGTH}
        </span>
        <div id={style.editActions}>
          <button id={style.editCancel} type="button" onClick={handleCancel}>
            Cancel
          </button>
          <button
            id={style.editSave}
            type="submit"
            aria-disabled={!canSubmit() ? "true" : undefined}
            aria-busy={pending() ? "true" : "false"}
          >
            {pending() ? "Saving..." : "Save"}
          </button>
        </div>
      </footer>
    </form>
  );
}
