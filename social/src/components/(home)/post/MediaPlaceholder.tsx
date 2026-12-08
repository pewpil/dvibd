import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import image from "../../../assets/components/post/mediaPlacholder/image.svg";
import style from "../../../styles/components/(home)/post/MediaPlaceholder.module.css";

interface MediaPlaceholderProps {
  count?: number;
}

interface MediaDot {
  edge: boolean;
  active: boolean;
}

export default function MediaPlaceholder(
  props: MediaPlaceholderProps,
): JSX.Element {
  const count = (): number => props.count ?? 1;

  const dots = (): MediaDot[] => {
    const total: number = Math.min(count(), 5);
    const overflow: boolean = count() > 5;
    return Array.from({ length: total }, (_, index: number): MediaDot => ({
      edge: overflow && (index === 0 || index === total - 1),
      active: overflow ? index === 2 : index === 0,
    }));
  };

  return (
    <figure id={style.mediaPlaceholder}>
      <img id={style.mediaIcon} src={image} alt="" />
      <Show when={count() > 1}>
        <ol id={style.mediaDots}>
          <For each={dots()}>
            {(dot) => (
              <li
                class={[
                  style.mediaDot,
                  dot.edge ? style.mediaDotEdge : undefined,
                  dot.active ? style.mediaDotActive : undefined,
                ]}
              />
            )}
          </For>
        </ol>
      </Show>
    </figure>
  );
}
