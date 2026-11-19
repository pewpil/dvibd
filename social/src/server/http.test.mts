import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasJsonContentType,
  isCrossOrigin,
  noStoreJson,
} from "./http.ts";

const REQUEST_URL: string = "https://social.example.test/session";

function requestWith(headers: Record<string, string>): Request {
  return new Request(REQUEST_URL, { headers });
}

test("isCrossOrigin is false for a request with no headers", (): void => {
  assert.equal(isCrossOrigin(requestWith({})), false);
});

test("isCrossOrigin is false when the origin matches the request origin", (): void => {
  const request: Request = requestWith({
    origin: "https://social.example.test",
  });

  assert.equal(isCrossOrigin(request), false);
});

test("isCrossOrigin is false for same-origin fetch metadata", (): void => {
  const request: Request = requestWith({ "sec-fetch-site": "same-origin" });

  assert.equal(isCrossOrigin(request), false);
});

test("isCrossOrigin is false for none fetch metadata", (): void => {
  const request: Request = requestWith({ "sec-fetch-site": "none" });

  assert.equal(isCrossOrigin(request), false);
});

test("isCrossOrigin is true when the origin does not match", (): void => {
  const request: Request = requestWith({
    origin: "https://attacker.example.test",
  });

  assert.equal(isCrossOrigin(request), true);
});

test("isCrossOrigin is true for cross-site fetch metadata", (): void => {
  const request: Request = requestWith({ "sec-fetch-site": "cross-site" });

  assert.equal(isCrossOrigin(request), true);
});

test("isCrossOrigin is true for same-site fetch metadata", (): void => {
  const request: Request = requestWith({ "sec-fetch-site": "same-site" });

  assert.equal(isCrossOrigin(request), true);
});

test("hasJsonContentType is true for application/json", (): void => {
  const request: Request = requestWith({ "content-type": "application/json" });

  assert.equal(hasJsonContentType(request), true);
});

test("hasJsonContentType is true for application/json with a charset", (): void => {
  const request: Request = requestWith({
    "content-type": "application/json; charset=utf-8",
  });

  assert.equal(hasJsonContentType(request), true);
});

test("hasJsonContentType is false for text/plain", (): void => {
  const request: Request = requestWith({ "content-type": "text/plain" });

  assert.equal(hasJsonContentType(request), false);
});

test("hasJsonContentType is false when the header is missing", (): void => {
  const request: Request = requestWith({});

  assert.equal(hasJsonContentType(request), false);
});

test("hasJsonContentType is false when the header is empty", (): void => {
  const request: Request = requestWith({ "content-type": "" });

  assert.equal(hasJsonContentType(request), false);
});

test("noStoreJson returns a JSON body with cache-control no-store", async (): Promise<void> => {
  const response: Response = noStoreJson({ ok: true });

  assert.equal(response.headers.get("cache-control"), "no-store");

  const body: unknown = await response.json();

  assert.deepEqual(body, { ok: true });
});
