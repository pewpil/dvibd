import { createEffect, createSignal, type Accessor } from "solid-js";

/**
 * Reports whether a pane's sticky header has reached the pane's top edge.
 * The element accessors are plain refs; the tracked value is `enabled` and the
 * elements captured on the settle after the first render.
 */
export function useStuckScroll(
  container: () => HTMLElement | null,
  header: () => HTMLElement | null,
  enabled: () => boolean = () => true,
): Accessor<boolean> {
  const [stuck, setStuck] = createSignal<boolean>(false);

  createEffect(
    () => ({
      enabled: enabled(),
      container: container(),
      header: header(),
    }),
    (state) => {
      if (
        !state.enabled ||
        state.container === null ||
        state.header === null
      ) {
        setStuck(false);
        return;
      }
      const containerElement: HTMLElement = state.container;
      const headerElement: HTMLElement = state.header;
      const handleScroll = (): void => {
        const containerTop: number =
          containerElement.getBoundingClientRect().top;
        const headerTop: number = headerElement.getBoundingClientRect().top;
        setStuck(headerTop <= containerTop + 1);
      };
      handleScroll();
      containerElement.addEventListener("scroll", handleScroll, {
        passive: true,
      });
      window.addEventListener("resize", handleScroll);
      return (): void => {
        containerElement.removeEventListener("scroll", handleScroll);
        window.removeEventListener("resize", handleScroll);
      };
    },
  );

  return stuck;
}
