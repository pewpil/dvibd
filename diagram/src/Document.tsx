import type { ParentProps } from "solid-js";
import type { JSX } from "@solidjs/web";
import { getRequestEvent, HydrationScript, isServer } from "@solidjs/web";

type Theme = "light" | "dark";

/**
 * The diagram-theme cookie from the request, parsed with the same rules as
 * ThemeToggle. Undefined keeps the system-preference fallback.
 */
function requestTheme(): Theme | undefined {
  if (!isServer) {
    return undefined;
  }
  const cookie: string = getRequestEvent()?.request.headers.get("cookie") ?? "";
  const match: RegExpMatchArray | null = cookie.match(
    /(?:^|;\s*)diagram-theme=([^;]+)/,
  );
  const value: string | undefined = match?.[1];
  return value === "dark" || value === "light" ? value : undefined;
}

export default function Document(props: ParentProps): JSX.Element {
  return (
    <html lang="en" data-theme={requestTheme()}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="alternate icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
        <title>diagram</title>
        <HydrationScript />
      </head>
      <body>{props.children}</body>
    </html>
  );
}
