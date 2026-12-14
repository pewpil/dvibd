import { Title } from "@solidjs/meta";
import type { RouteDefinition } from "@solidjs/router";
import { createMemo } from "solid-js";
import Counter from "../../components/Counter";
import { getAppStatus } from "../../lib/app";
import style from "../../styles/pages/(gui)/index.module.css";

export const route = {
  preload: () => void getAppStatus(),
} satisfies RouteDefinition;

export default function Home() {
  const status = createMemo(() => getAppStatus());

  return (
    <main id={style.home}>
      <Title>{status().app}</Title>
      <p id={style.kicker}>Solid 2.0 Start mode</p>
      <h1>{status().app}</h1>
      <p id={style.lead}>
        The app shell, streaming SSR, server functions, and API routes are
        running.
      </p>
      <p id={style.status}>Server status: {status().status}.</p>
      <Counter />
    </main>
  );
}
