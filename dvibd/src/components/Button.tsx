import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import style from "../styles/components/Button.module.css";

export interface ButtonProps {
  children: JSX.Element;
  variant?: "primary" | "secondary" | "ghost" | "inverse";
  pending?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  href?: string;
  onClick?: () => void;
}

/**
 * One action control: an <a> when href is given, a <button> otherwise.
 * The pending label is supplied by the caller as children.
 */
export default function Button(props: ButtonProps): JSX.Element {
  const variant = (): string => style[props.variant ?? "primary"];

  const state = (): string | undefined => {
    if (props.pending === true) {
      return style.pending;
    }
    if (props.disabled === true) {
      return style.disabled;
    }
    return undefined;
  };

  const classes = (): string =>
    [variant(), state()].filter((name): name is string => Boolean(name)).join(" ");

  const isDisabled = (): boolean =>
    props.disabled === true || props.pending === true;

  const handleClick = (): void => {
    if (isDisabled()) {
      return;
    }
    props.onClick?.();
  };

  return (
    <Show
      when={props.href}
      fallback={
        <button
          id={style.button}
          class={classes()}
          type={props.type ?? "button"}
          disabled={isDisabled()}
          aria-busy={props.pending === true ? "true" : undefined}
          onClick={handleClick}
        >
          {props.children}
        </button>
      }
    >
      {(href) => (
        <a
          id={style.button}
          class={classes()}
          href={isDisabled() ? undefined : href()}
          aria-disabled={isDisabled() ? "true" : undefined}
          aria-busy={props.pending === true ? "true" : undefined}
          onClick={handleClick}
        >
          {props.children}
        </a>
      )}
    </Show>
  );
}
