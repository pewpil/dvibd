import { createMiddleware } from "@solidjs/start/middleware";
import { getCookie } from "h3";
import { getRequestEvent } from "solid-js/web";
import { hasJsonContentType, isCrossOrigin } from "./server/http";
import {
  SESSION_COOKIE,
  validateRefreshToken,
  type VerifiedRefreshToken,
} from "./server/tokens";

const PROTECTED_PATHS: string[] = [
  "/explore",
  "/notifications",
  "/bookmarks",
  "/settings",
];

const AUTH_PAGES: string[] = ["/login", "/signup"];

const AUTH_POST_PATHS: string[] = ["/login", "/signup", "/refresh", "/logout"];

const JSON_POST_PATHS: string[] = ["/login", "/signup", "/refresh"];

const SERVER_FUNCTION_PATH: string = "/_server";

const MAX_SERVER_FUNCTION_BODY_BYTES: number = 262144;

const MAX_SERVER_FUNCTION_QUERY_LENGTH: number = 65536;

function redirectTo(path: string): Response {
  return new Response(null, { status: 302, headers: { Location: path } });
}

function reject(
  status: number,
  message: string,
  headers: HeadersInit = {},
): Response {
  const responseHeaders: Headers = new Headers(headers);
  responseHeaders.set("cache-control", "no-store");
  return new Response(message, { status: status, headers: responseHeaders });
}

function serverFunctionGuard(request: Request, url: URL): Response | null {
  if (request.method !== "GET" && request.method !== "POST") {
    return reject(405, "Method Not Allowed", { Allow: "GET, POST" });
  }
  if (isCrossOrigin(request)) {
    return reject(403, "Forbidden");
  }
  if (request.method === "POST") {
    const contentLength: string | null = request.headers.get("content-length");
    if (contentLength !== null) {
      const declaredLength: number = Number(contentLength);
      if (
        Number.isFinite(declaredLength) &&
        declaredLength > MAX_SERVER_FUNCTION_BODY_BYTES
      ) {
        return reject(413, "Payload Too Large");
      }
    }
  }
  const queryLength: number = url.search.startsWith("?")
    ? url.search.length - 1
    : url.search.length;
  if (queryLength > MAX_SERVER_FUNCTION_QUERY_LENGTH) {
    return reject(414, "URI Too Long");
  }
  return null;
}

function authPostGuard(request: Request, pathname: string): Response | null {
  if (!AUTH_POST_PATHS.includes(pathname)) {
    return null;
  }
  if (isCrossOrigin(request)) {
    return reject(403, "Forbidden");
  }
  if (JSON_POST_PATHS.includes(pathname) && !hasJsonContentType(request)) {
    return reject(415, "Unsupported Media Type");
  }
  return null;
}

export default createMiddleware([
  async (event) => {
    const requestEvent = getRequestEvent();
    if (!requestEvent) {
      return;
    }
    const request: Request = requestEvent.request;
    const url: URL = new URL(request.url);
    const pathname: string = url.pathname;

    if (
      pathname === SERVER_FUNCTION_PATH ||
      pathname.startsWith(SERVER_FUNCTION_PATH)
    ) {
      const serverFunctionResponse: Response | null = serverFunctionGuard(
        request,
        url,
      );
      if (serverFunctionResponse !== null) {
        return serverFunctionResponse;
      }
    }

    if (request.method === "POST") {
      const authResponse: Response | null = authPostGuard(request, pathname);
      if (authResponse !== null) {
        return authResponse;
      }
    }

    const raw: string | undefined = getCookie(event, SESSION_COOKIE);
    const verified: VerifiedRefreshToken | null =
      raw === undefined ? null : await validateRefreshToken(raw);
    requestEvent.locals.loggedIn = verified !== null;

    if (request.method !== "GET") {
      return;
    }
    if (verified === null && PROTECTED_PATHS.includes(pathname)) {
      return redirectTo("/login");
    }
    if (verified !== null && AUTH_PAGES.includes(pathname)) {
      return redirectTo("/");
    }
  },
]);
