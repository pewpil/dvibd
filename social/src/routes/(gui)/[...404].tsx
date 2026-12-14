import { httpStatus } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import type { RouteDefinition } from "@solidjs/router";
import style from "../../styles/pages/(gui)/notFound.module.css";

export const route: RouteDefinition = {
  preload: (): void => {
    httpStatus(404);
  },
};

export default function NotFound(): JSX.Element {
  return (
    <main id={style.notFoundPage}>
      <p id={style.notFoundKicker}>404</p>
      <h1 id={style.notFoundTitle}>Page not found</h1>
      <p id={style.notFoundText}>
        The link may be broken or the page may have moved.
      </p>
      <a href="/" id={style.notFoundLink}>
        Back to home
      </a>
    </main>
  );
}
