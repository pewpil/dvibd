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

export function noStoreJson(body: unknown, init?: ResponseInit): Response {
  const response: Response = Response.json(body, init);
  response.headers.set("cache-control", "no-store");
  return response;
}
