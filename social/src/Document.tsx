import type { ParentProps } from "solid-js";
import { getRequestEvent, HydrationScript, isServer } from "@solidjs/web";

const THEME_KEY = "dvibd-theme";

function requestTheme(): "light" | "dark" | undefined {
  if (!isServer) {
    return undefined;
  }
  const cookie: string = getRequestEvent()?.request.headers.get("cookie") ?? "";
  const match: RegExpMatchArray | null = cookie.match(
    new RegExp(`(?:^|;\\s*)${THEME_KEY}=([^;]+)`),
  );
  if (match?.[1] === "dark") {
    return "dark";
  }
  if (match?.[1] === "light") {
    return "light";
  }
  return undefined;
}

export default function Document(props: ParentProps) {
  return (
    <html lang="en" data-theme={requestTheme()}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="alternate icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
        <title>social</title>
        <HydrationScript />
      </head>
      <body>{props.children}</body>
    </html>
  );
}
