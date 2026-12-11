import "server-only";
import type { Stats } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "virtual:solid-env/server";

/**
 * Binary storage for uploads. `Upload` rows keep metadata only; the bytes live
 * in the local filesystem during development and tests, and in a private
 * Supabase Storage bucket in production.
 *
 * Keys are `userId/uuid.ext`. Every key is validated and every path segment is
 * encoded before it reaches a path or URL.
 */

export type StorageDriver = "local" | "supabase";

interface SupabaseStorageConfig {
  baseUrl: string;
  bucket: string;
  serviceRoleKey: string;
}

const DEFAULT_UPLOAD_DIR: string = path.resolve(
  process.cwd(),
  ".data/uploads",
);
const MISSING_FILE_CODE: string = "ENOENT";
const SIGNED_URL_PREFIX: string = "/storage/v1";
const SUPABASE_OBJECT_PREFIX: string = "/storage/v1/object";
const ABSOLUTE_URL_PATTERN: RegExp = /^https?:\/\//u;

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === MISSING_FILE_CODE
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Hosted deployments have an ephemeral, per-instance filesystem, so the local
 * driver is never valid there. This matches `resolveDatabaseUrl` in config.ts.
 */
function isHostedDeployment(): boolean {
  return (
    process.env.NETLIFY === "true" ||
    process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined
  );
}

/**
 * Supabase reports a missing object from the signing endpoint as a 404 or, in
 * some versions, a 400 with a `not_found` body. Neither is a server failure.
 */
async function isObjectNotFound(response: Response): Promise<boolean> {
  if (response.status === 404) {
    return true;
  }
  if (response.status !== 400) {
    return false;
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return false;
  }
  if (!isRecord(payload)) {
    return false;
  }
  return (
    payload.statusCode === "404" ||
    payload.statusCode === 404 ||
    payload.error === "not_found"
  );
}

/**
 * Reject any key that is absolute, empty, or has a `.`/`..` segment. The
 * resolver below repeats the containment check; this stops the unsafe forms
 * before they reach a filesystem path or a URL.
 */
function assertStorageKey(storageKey: string): void {
  if (
    storageKey.length === 0 ||
    storageKey.startsWith("/") ||
    storageKey.includes("\\") ||
    storageKey.includes("\0") ||
    storageKey
      .split("/")
      .some(
        (segment: string): boolean =>
          segment.length === 0 || segment === "." || segment === "..",
      )
  ) {
    throw new Error("Invalid storage key.");
  }
}

function uploadRoot(): string {
  const configured: string | undefined = env.UPLOAD_DIR;
  if (configured === undefined || configured.trim() === "") {
    return DEFAULT_UPLOAD_DIR;
  }
  return path.resolve(process.cwd(), configured);
}

function localPathOf(storageKey: string): string {
  const root: string = uploadRoot();
  const target: string = path.resolve(root, storageKey);
  const relative: string = path.relative(root, target);
  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error("Invalid storage key.");
  }
  return target;
}

function supabaseConfig(): SupabaseStorageConfig {
  const baseUrl: string | undefined = env.SUPABASE_URL;
  const bucket: string | undefined = env.SUPABASE_STORAGE_BUCKET;
  const serviceRoleKey: string | undefined = env.SUPABASE_SERVICE_ROLE_KEY;
  if (
    baseUrl === undefined ||
    baseUrl.trim() === "" ||
    bucket === undefined ||
    bucket.trim() === "" ||
    serviceRoleKey === undefined ||
    serviceRoleKey.trim() === ""
  ) {
    const missing: string[] = [];
    if (baseUrl === undefined || baseUrl.trim() === "") {
      missing.push("SUPABASE_URL");
    }
    if (bucket === undefined || bucket.trim() === "") {
      missing.push("SUPABASE_STORAGE_BUCKET");
    }
    if (serviceRoleKey === undefined || serviceRoleKey.trim() === "") {
      missing.push("SUPABASE_SERVICE_ROLE_KEY");
    }
    throw new Error(
      `Supabase Storage is not configured: ${missing.join(", ")}.`,
    );
  }
  return {
    baseUrl: baseUrl.replace(/\/+$/u, ""),
    bucket: bucket,
    serviceRoleKey: serviceRoleKey,
  };
}

function encodeStoragePath(storageKey: string): string {
  return storageKey
    .split("/")
    .map((segment: string): string => encodeURIComponent(segment))
    .join("/");
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer: ArrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function objectUrl(
  config: SupabaseStorageConfig,
  storageKey: string,
): string {
  return `${config.baseUrl}${SUPABASE_OBJECT_PREFIX}/${encodeURIComponent(config.bucket)}/${encodeStoragePath(storageKey)}`;
}

function authHeaders(config: SupabaseStorageConfig): Headers {
  const headers: Headers = new Headers();
  headers.set("authorization", `Bearer ${config.serviceRoleKey}`);
  headers.set("apikey", config.serviceRoleKey);
  return headers;
}

/**
 * The active driver. Hosted deployments and production must use an object
 * store: the filesystem is ephemeral and per-instance there, so `local` is
 * refused. A local run outside those modes needs no `UPLOAD_DIR`.
 */
export function driver(): StorageDriver {
  // The env schema defaults this to "local"; the fallback also keeps the
  // live-process.env test stub, which does not apply schema defaults, correct.
  const selected: StorageDriver = env.STORAGE_DRIVER ?? "local";
  if (
    selected === "local" &&
    (process.env.NODE_ENV === "production" || isHostedDeployment())
  ) {
    throw new Error(
      "STORAGE_DRIVER=local is not allowed in production or on a hosted " +
        "deployment. Set STORAGE_DRIVER=supabase and configure " +
        "SUPABASE_URL, SUPABASE_STORAGE_BUCKET, and " +
        "SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  return selected;
}

export async function putObject(
  storageKey: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  assertStorageKey(storageKey);
  if (driver() === "local") {
    const target: string = localPathOf(storageKey);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
    return;
  }
  const config: SupabaseStorageConfig = supabaseConfig();
  const headers: Headers = authHeaders(config);
  headers.set("content-type", contentType);
  headers.set("x-upsert", "true");
  const response: Response = await fetch(objectUrl(config, storageKey), {
    method: "POST",
    headers: headers,
    body: toArrayBuffer(bytes),
  });
  // The error intentionally carries no key or response body.
  if (!response.ok) {
    throw new Error(`Storage upload failed with status ${response.status}.`);
  }
  await response.arrayBuffer();
}

export async function getObject(
  storageKey: string,
): Promise<Uint8Array | null> {
  assertStorageKey(storageKey);
  if (driver() === "local") {
    try {
      const file: Buffer = await readFile(localPathOf(storageKey));
      return new Uint8Array(file);
    } catch (error: unknown) {
      if (isMissingFile(error)) {
        return null;
      }
      throw error;
    }
  }
  const config: SupabaseStorageConfig = supabaseConfig();
  const response: Response = await fetch(objectUrl(config, storageKey), {
    method: "GET",
    headers: authHeaders(config),
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Storage read failed with status ${response.status}.`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Whether the stored object exists. Metadata rows may outlive their object
 * (a failed cleanup, a deleted bucket item), so callers check before serving
 * or attaching.
 */
export async function objectExists(
  storageKey: string,
): Promise<boolean> {
  assertStorageKey(storageKey);
  if (driver() === "local") {
    try {
      const stats: Stats = await stat(localPathOf(storageKey));
      return stats.isFile();
    } catch (error: unknown) {
      if (isMissingFile(error)) {
        return false;
      }
      throw error;
    }
  }
  const config: SupabaseStorageConfig = supabaseConfig();
  const response: Response = await fetch(objectUrl(config, storageKey), {
    method: "HEAD",
    headers: authHeaders(config),
  });
  if (response.status === 404) {
    return false;
  }
  if (response.status !== 200) {
    throw new Error(
      `Storage existence check failed with status ${response.status}.`,
    );
  }
  return true;
}

export async function deleteObject(storageKey: string): Promise<void> {
  assertStorageKey(storageKey);
  if (driver() === "local") {
    await rm(localPathOf(storageKey), { force: true });
    return;
  }
  const config: SupabaseStorageConfig = supabaseConfig();
  const response: Response = await fetch(objectUrl(config, storageKey), {
    method: "DELETE",
    headers: authHeaders(config),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Storage delete failed with status ${response.status}.`);
  }
}

/**
 * A short-lived signed URL for direct media reads. The local driver returns
 * null: its route proxies the bytes instead. A relative Supabase path is
 * resolved against `${SUPABASE_URL}/storage/v1`.
 */
export async function signedUrl(
  storageKey: string,
  expiresInSeconds: number,
): Promise<string | null> {
  assertStorageKey(storageKey);
  if (driver() === "local") {
    return null;
  }
  if (!Number.isFinite(expiresInSeconds) || expiresInSeconds <= 0) {
    throw new Error("Invalid signed URL expiry.");
  }
  const config: SupabaseStorageConfig = supabaseConfig();
  const expiresIn: number = Math.max(1, Math.floor(expiresInSeconds));
  const headers: Headers = authHeaders(config);
  headers.set("content-type", "application/json");
  const response: Response = await fetch(
    `${config.baseUrl}${SIGNED_URL_PREFIX}/object/sign/${encodeURIComponent(config.bucket)}/${encodeStoragePath(storageKey)}`,
    {
      method: "POST",
      headers: headers,
      body: JSON.stringify({ expiresIn: expiresIn }),
    },
  );
  if (await isObjectNotFound(response)) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Storage signing failed with status ${response.status}.`);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Storage signing returned an invalid response.");
  }
  const signed: unknown = isRecord(payload) ? payload.signedURL : undefined;
  if (typeof signed !== "string" || signed.length === 0) {
    throw new Error("Storage signing returned no signed URL.");
  }
  if (ABSOLUTE_URL_PATTERN.test(signed)) {
    return signed;
  }
  const separator: string = signed.startsWith("/") ? "" : "/";
  return `${config.baseUrl}${SIGNED_URL_PREFIX}${separator}${signed}`;
}
