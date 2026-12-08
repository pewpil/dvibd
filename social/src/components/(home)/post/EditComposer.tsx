import { createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { updatePostText } from "../../../lib/demo";
import { MAX_STAT_LENGTH, type PostEditResult } from "../../../types/social";
import style from "../../../styles/components/(home)/post/EditComposer.module.css";

interface EditComposerProps {
  postId: string;
  initialText: string;
  onClose: () => void;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    window.setTimeout(resolve, milliseconds);
  });
}

export default function EditComposer(props: EditComposerProps): JSX.Element {
  let textarea: HTMLTextAreaElement | undefined;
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

  const handleInput = (
    event: InputEvent & { currentTarget: HTMLTextAreaElement; target: Element },
  ): void => {
    setText(event.currentTarget.value);
    setError(undefined);
  };

  const handleSubmit = async (
    event: SubmitEvent & { currentTarget: HTMLFormElement; target: Element },
  ): Promise<void> => {
    event.preventDefault();
    if (!canSubmit()) {
      return;
    }
    setPending(true);
    setError(undefined);
    await pause(220);
    const result: PostEditResult = updatePostText(props.postId, text());
    if (result.ok) {
      props.onClose();
    } else {
      setError(result.error);
    }
    setPending(false);
  };

  const handleCancel = (): void => {
    setError(undefined);
    props.onClose();
  };

  onSettled((): void => {
    textarea?.focus();
  });

  return (
    <form id={style.editComposer} onSubmit={handleSubmit}>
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
