import { createSignal, For, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import style from "../../../styles/components/(home)/profile/ProfileTabs.module.css";

interface ProfileTabsProps {
  tabs: string[];
  value: string;
  onChange: (tab: string) => void;
  headerHeight?: number;
  onStuckChange?: (stuck: boolean) => void;
  inHeader?: boolean;
}

export default function ProfileTabs(props: ProfileTabsProps): JSX.Element {
  const [stuck, setStuck] = createSignal<boolean>(false);
  let tabsEl: HTMLDivElement | undefined;

  const tabsClass = (): string =>
    [
      props.inHeader ? style.inHeader : undefined,
      stuck() ? style.hiddenTabs : undefined,
    ]
      .filter(Boolean)
      .join(" ");

  onSettled((): (() => void) | void => {
    if (tabsEl === undefined) {
      return;
    }
    const onScroll = (): void => {
      if (!props.headerHeight || tabsEl === undefined) return;
      const rect: DOMRect = tabsEl.getBoundingClientRect();
      if (rect.top <= props.headerHeight) setStuck(true);
      else if (rect.top >= props.headerHeight + rect.height) setStuck(false);
      props.onStuckChange?.(stuck());
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  });

  return (
    <div
      id={style.profileTabs}
      ref={tabsEl}
      class={tabsClass()}
      role="tablist"
    >
      <For each={props.tabs}>
        {(tab) => (
          <button
            type="button"
            role="tab"
            aria-selected={props.value === tab ? "true" : "false"}
            class={props.value === tab ? style.activeTab : undefined}
            onClick={() => props.onChange(tab)}
          >
            {tab}
          </button>
        )}
      </For>
    </div>
  );
}
