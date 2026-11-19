import { readSession, type SessionPayload } from "./session";
import type { SafeUser } from "./user";

const JSON_MEDIA_TYPE: string = "application/json";
const SAFE_FETCH_SITES: ReadonlySet<string> = new Set<string>([
  "same-origin",
  "none",
]);

export function hasJsonContentType(request: Request): boolean {
  const contentType: string | null = request.headers.get("content-type");
  if (contentType === null) {
    return false;
  }
  const mediaType: string =
    contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === JSON_MEDIA_TYPE;
}

export function isCrossOrigin(request: Request): boolean {
  const origin: string | null = request.headers.get("origin");
  if (origin !== null) {
    const requestOrigin: string = new URL(request.url).origin;
    if (origin !== requestOrigin) {
      return true;
    }
  }
  const fetchSite: string | null = request.headers.get("sec-fetch-site");
  if (
    fetchSite !== null &&
    !SAFE_FETCH_SITES.has(fetchSite.trim().toLowerCase())
  ) {
    return true;
  }
  return false;
}

export async function currentUser(): Promise<SafeUser | null> {
  const session: SessionPayload | null = await readSession();
  if (session === null) {
    return null;
  }
  return session.user;
}

export function unauthorized(): Response {
  return Response.json({ error: "Sign in required." }, { status: 401 });
}

export function forbidden(): Response {
  return Response.json(
    { error: "You do not have access to this conversation." },
    { status: 403 },
  );
}

export function notFound(): Response {
  return Response.json({ error: "Conversation not found." }, { status: 404 });
}
