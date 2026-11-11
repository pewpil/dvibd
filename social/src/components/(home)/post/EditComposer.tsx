import { createEffect, createSignal, on, onMount, type JSX } from "solid-js";
import { useSubmission } from "@solidjs/router";
import { updatePostText } from "../../../server/posts";
import { MAX_STAT_LENGTH, type PostEditResult } from "../../../types/social";
import style from "../../../styles/components/(home)/post/EditComposer.module.css";

interface EditComposerProps {
  postId: string;
  initialText: string;
  onClose: () => void;
}

export default function EditComposer(props: EditComposerProps): JSX.Element {
  let textarea: HTMLTextAreaElement | undefined;
  const matchesPost = (input: unknown): boolean => {
    const candidate: unknown = Array.isArray(input) ? input[0] : input;
    if (candidate instanceof URLSearchParams) {
      return candidate.get("postId") === props.postId;
    }
    if (candidate instanceof FormData) {
      const value: FormDataEntryValue | null = candidate.get("postId");
      return typeof value === "string" ? value === props.postId : false;
    }
    return false;
  };
  const submission = useSubmission(updatePostText, matchesPost);
  const [text, setText] = createSignal<string>(props.initialText);
  const idBase = (): string => `${style.editComposer}-${props.postId}`;
  const textId = (): string => `${idBase()}-text`;
  const countId = (): string => `${idBase()}-count`;
  const errorId = (): string => `${idBase()}-error`;
  const pending = (): boolean => submission.pending === true;
  const canSubmit = (): boolean => text().trim().length > 0 && !pending();
  const error = (): string | undefined => {
    if (submission.error !== undefined) {
      return "Could not save your changes. Try again.";
    }
    const result: PostEditResult | undefined = submission.result;
    if (result !== undefined && !result.ok) {
      return result.error;
    }
    return undefined;
  };
  const describedBy = (): string => {
    const ids: string[] = [countId()];
    if (error() !== undefined) {
      ids.push(errorId());
    }
    return ids.join(" ");
  };

  const clearSubmission = (): void => {
    if (submission.result !== undefined || submission.error !== undefined) {
      submission.clear();
    }
  };

  const handleInput = (
    event: InputEvent & { currentTarget: HTMLTextAreaElement; target: Element },
  ): void => {
    setText(event.currentTarget.value);
    clearSubmission();
  };

  const handleSubmit = (
    event: SubmitEvent & { currentTarget: HTMLFormElement; target: Element },
  ): void => {
    if (!canSubmit()) {
      event.preventDefault();
    }
  };

  const handleCancel = (): void => {
    clearSubmission();
    props.onClose();
  };

  onMount((): void => {
    textarea?.focus();
  });

  createEffect(
    on(
      () => submission.result,
      (result) => {
        if (result?.ok !== true) {
          return;
        }
        props.onClose();
      },
      { defer: true },
    ),
  );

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
        maxLength={MAX_STAT_LENGTH}
        aria-label="Edit post text"
        aria-invalid={error() !== undefined ? "true" : undefined}
        aria-describedby={describedBy()}
        value={text()}
        onInput={handleInput}
        readOnly={pending() ? true : undefined}
      />
      {error() !== undefined ? (
        <p id={errorId()} role="alert" aria-live="assertive">
          {error()}
        </p>
      ) : null}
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
          >
            {pending() ? "Saving..." : "Save"}
          </button>
        </div>
      </footer>
    </form>
  );
}
