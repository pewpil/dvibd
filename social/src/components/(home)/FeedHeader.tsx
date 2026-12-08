import { createSignal, onSettled, type ParentProps } from "solid-js";
import style from "../../styles/components/(home)/FeedHeader.module.css";

interface FeedHeaderProps extends ParentProps {
  noBottomBorder?: boolean;
  ref?: (el: HTMLElement) => void;
}

export default function FeedHeader(props: FeedHeaderProps) {
  const [stuck, setStuck] = createSignal<boolean>(false);
  let header: HTMLElement | undefined;

  const headerClass = (): string =>
    [
      stuck() ? style.stuck : undefined,
      props.noBottomBorder ? style.noBottomBorder : undefined,
    ]
      .filter(Boolean)
      .join(" ");

  onSettled((): (() => void) | void => {
    if (header === undefined) {
      return;
    }
    const onScroll = (): void => {
      if (header !== undefined) {
        setStuck(header.getBoundingClientRect().top <= 0);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  });

  return (
    <header
      id={style.feedHeader}
      ref={(el: HTMLElement) => {
        header = el;
        props.ref?.(el);
      }}
      class={headerClass()}
    >
      {props.children}
    </header>
  );
}
