/**
 * The storage adapter without a network or a hosted bucket: the local driver
 * runs against the per-test temporary upload root from the server setup, and
 * the Supabase driver is exercised with a stubbed `fetch`, so the request
 * URL, auth headers, body, and signed-URL resolution are all asserted from
 * the call the adapter would make in production.
 */
import { access } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deleteObject,
  getObject,
  objectExists,
  putObject,
  signedUrl,
} from "./storage";

const SUPABASE_URL: string = "https://project.supabase.co";
const SUPABASE_BUCKET: string = "private-bucket";
const SERVICE_ROLE_KEY: string = "test-service-role-key";

function useSupabase(): void {
  process.env.STORAGE_DRIVER = "supabase";
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_STORAGE_BUCKET = SUPABASE_BUCKET;
  process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;
}

function testUploadDir(): string {
  const dir: string | undefined = process.env.UPLOAD_DIR;
  if (dir === undefined || dir.length === 0) {
    throw new Error("UPLOAD_DIR is not set for the server tests.");
  }
  return dir;
}

afterEach((): void => {
  vi.unstubAllGlobals();
  process.env.STORAGE_DRIVER = "local";
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_STORAGE_BUCKET;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NETLIFY;
  delete process.env.AWS_LAMBDA_FUNCTION_NAME;
});

describe("local storage driver", () => {
  it("round-trips bytes under UPLOAD_DIR and reports a deleted object as missing", async () => {
    const key: string = "user_1/round-trip.bin";
    const bytes: Uint8Array = new Uint8Array([0, 1, 2, 253, 254, 255]);

    await putObject(key, bytes, "application/octet-stream");
    const read: Uint8Array | null = await getObject(key);
    if (read === null) {
      throw new Error("Expected the local driver to return the stored bytes.");
    }
    expect(Buffer.from(read).equals(Buffer.from(bytes))).toBe(true);

    await deleteObject(key);
    expect(await getObject(key)).toBeNull();
  });

  it("rejects traversal, absolute, and empty keys before touching the filesystem", async () => {
    const unsafeKeys: string[] = [
      "",
      "/etc/passwd",
      "../escape.png",
      "user/../../escape.png",
      "user/./file.png",
      "user//file.png",
      "user\\file.png",
      "user/\0file.png",
    ];

    for (const key of unsafeKeys) {
      await expect(putObject(key, new Uint8Array([1]), "image/png")).rejects.toThrow(
        "Invalid storage key.",
      );
      await expect(getObject(key)).rejects.toThrow("Invalid storage key.");
    }
  });

  it("reports local object existence for a present and a missing key", async () => {
    const key: string = "user_1/existence.bin";
    expect(await objectExists(key)).toBe(false);

    await putObject(key, new Uint8Array([9, 8, 7]), "application/octet-stream");
    expect(await objectExists(key)).toBe(true);

    await deleteObject(key);
    expect(await objectExists(key)).toBe(false);
  });
});

describe("hosted deployment guard", () => {
  it("refuses a local storage operation when NETLIFY=true", async () => {
    process.env.STORAGE_DRIVER = "local";
    process.env.NETLIFY = "true";

    await expect(
      putObject(
        "hosted/netlify.bin",
        new Uint8Array([1]),
        "application/octet-stream",
      ),
    ).rejects.toThrow(/local is not allowed/);
    await expect(
      access(join(testUploadDir(), "hosted/netlify.bin")),
    ).rejects.toThrow();
  });

  it("refuses a local storage operation when AWS_LAMBDA_FUNCTION_NAME is set", async () => {
    process.env.STORAGE_DRIVER = "local";
    process.env.AWS_LAMBDA_FUNCTION_NAME = "dvibd-message";

    await expect(
      putObject(
        "hosted/lambda.bin",
        new Uint8Array([1]),
        "application/octet-stream",
      ),
    ).rejects.toThrow(/local is not allowed/);
    await expect(
      access(join(testUploadDir(), "hosted/lambda.bin")),
    ).rejects.toThrow();
  });

  it("uses the Supabase driver on a hosted deployment without touching the local path", async () => {
    useSupabase();
    process.env.NETLIFY = "true";
    const fetchMock = vi.fn<typeof fetch>(
      async (): Promise<Response> => new Response(null, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await putObject(
      "hosted/remote.bin",
      new Uint8Array([1, 2, 3]),
      "application/octet-stream",
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(
      access(join(testUploadDir(), "hosted/remote.bin")),
    ).rejects.toThrow();
  });
});

describe("Supabase storage driver (stubbed fetch)", () => {
  it("uploads bytes to the configured bucket with server-only auth headers", async () => {
    useSupabase();
    const fetchMock = vi.fn<typeof fetch>(
      async (): Promise<Response> => new Response(null, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const bytes: Uint8Array = new Uint8Array([137, 80, 78, 71]);

    await putObject("user_1/pixel image.png", bytes, "image/png");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [requestUrl, init] = fetchMock.mock.calls[0];
    expect(String(requestUrl)).toBe(
      `${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/user_1/pixel%20image.png`,
    );
    expect(init?.method).toBe("POST");
    const headers: Headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${SERVICE_ROLE_KEY}`);
    expect(headers.get("apikey")).toBe(SERVICE_ROLE_KEY);
    expect(headers.get("content-type")).toBe("image/png");
    expect(headers.get("x-upsert")).toBe("true");
    if (!(init?.body instanceof ArrayBuffer)) {
      throw new Error("Expected the upload body to be an ArrayBuffer.");
    }
    expect([...new Uint8Array(init.body)]).toEqual([...bytes]);
  });

  it("signs a Supabase object path and resolves it against the storage API", async () => {
    useSupabase();
    const signedPath: string =
      `/object/sign/${SUPABASE_BUCKET}/user_1/pixel%20image.png?token=abc`;
    const fetchMock = vi.fn<typeof fetch>(
      async (): Promise<Response> => Response.json({ signedURL: signedPath }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const url: string | null = await signedUrl("user_1/pixel image.png", 60);

    expect(url).toBe(
      `${SUPABASE_URL}/storage/v1${signedPath}`,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [requestUrl, init] = fetchMock.mock.calls[0];
    expect(String(requestUrl)).toBe(
      `${SUPABASE_URL}/storage/v1/object/sign/${SUPABASE_BUCKET}/user_1/pixel%20image.png`,
    );
    expect(init?.method).toBe("POST");
    const headers: Headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${SERVICE_ROLE_KEY}`);
    expect(headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({ expiresIn: 60 });
  });

  it("checks Supabase existence with a HEAD request and maps 404 to false", async () => {
    useSupabase();
    const statuses: number[] = [200, 404];
    const fetchMock = vi.fn<typeof fetch>(
      async (): Promise<Response> =>
        new Response(null, { status: statuses.shift() ?? 500 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await objectExists("user_1/present.png")).toBe(true);
    expect(await objectExists("user_1/missing.png")).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [requestUrl, init] = fetchMock.mock.calls[0];
    expect(String(requestUrl)).toBe(
      `${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/user_1/present.png`,
    );
    expect(init?.method).toBe("HEAD");
    const headers: Headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${SERVICE_ROLE_KEY}`);
  });

  it("returns null when the signing endpoint reports a missing object", async () => {
    useSupabase();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        async (): Promise<Response> => new Response(null, { status: 404 }),
      ),
    );

    expect(await signedUrl("user_1/missing.png", 60)).toBeNull();
  });

  it("returns null for Supabase's 400 not_found signing response", async () => {
    useSupabase();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        async (): Promise<Response> =>
          Response.json(
            { statusCode: "404", error: "not_found" },
            { status: 400 },
          ),
      ),
    );

    expect(await signedUrl("user_1/missing.png", 60)).toBeNull();
  });
});
