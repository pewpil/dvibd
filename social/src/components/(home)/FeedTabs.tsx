import { createSignal, For } from "solid-js";
import type { JSX } from "@solidjs/web";
import style from "../../styles/components/(home)/FeedTabs.module.css";

interface FeedTabsProps {
  tabs: string[];
  initial?: string;
  value?: string;
  onChange?: (tab: string) => void;
}

export default function FeedTabs(props: FeedTabsProps): JSX.Element {
  const [internal, setInternal] = createSignal<string | undefined>(undefined);
  const initial = (): string | undefined => props.initial ?? props.tabs[0];
  const active = (): string | undefined => props.value ?? internal() ?? initial();
  const select = (tab: string): void => {
    if (props.onChange !== undefined) {
      props.onChange(tab);
    } else {
      setInternal(tab);
    }
  };

  return (
    <div id={style.feedTabs}>
      <For each={props.tabs}>
        {(tab) => (
          <button
            type="button"
            class={active() === tab ? style.activeTab : undefined}
            onClick={() => select(tab)}
          >
            {tab}
          </button>
        )}
      </For>
    </div>
  );
}
