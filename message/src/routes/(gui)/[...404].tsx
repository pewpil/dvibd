import { Title } from "@solidjs/meta";
import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import style from "../../styles/pages/(gui)/notFound.module.css";

export const route = {
  preload: (): void => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound(): JSX.Element {
  return (
    <main id={style.notFound}>
      <Title>Page not found | Message</Title>
      <p id={style.kicker}>404</p>
      <h1>Page not found</h1>
      <p id={style.lead}>The page you asked for does not exist.</p>
      <a href="/">Go home</a>
    </main>
  );
}
