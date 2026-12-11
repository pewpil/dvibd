import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { randomUUID } from "node:crypto";
import {
  currentUser,
  isCrossOrigin,
  jsonError,
  noStoreJson,
  unauthorized,
} from "../../../server/api";
import { prisma } from "../../../server/db";
import {
  checkRateLimit,
  tooManyRequests,
  type RateLimitResult,
} from "../../../server/rateLimit";
import { deleteObject, putObject } from "../../../server/storage";
import type { AuthUser } from "../../../server/user";
import type { UploadDTO } from "../../../types/message";

const MAX_UPLOAD_BYTES: number = 5 * 1024 * 1024;
const MAX_MULTIPART_OVERHEAD_BYTES: number = 1024 * 1024;
const MAX_NAME_LENGTH: number = 200;
const MAX_EXTENSION_LENGTH: number = 10;
const FALLBACK_NAME: string = "file";
const MULTIPART_MEDIA_TYPE: string = "multipart/form-data";

const ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
  "application/pdf",
  "application/json",
  "text/plain",
  "text/markdown",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
  "video/mp4",
  "application/sketch",
]);

function stripUnsafeNameCharacters(name: string): string {
  let cleaned: string = "";
  for (const character of name) {
    const code: number = character.codePointAt(0) ?? 0;
    if (
      character === "/" ||
      character === "\\" ||
      code < 32 ||
      (code >= 127 && code <= 159)
    ) {
      continue;
    }
    cleaned += character;
  }
  return cleaned;
}

function sanitizeName(name: string): string {
  const trimmed: string = stripUnsafeNameCharacters(name)
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .trim();
  return trimmed.length === 0 ? FALLBACK_NAME : trimmed;
}

function extensionOf(name: string): string | null {
  const trimmed: string = name.trim();
  const dot: number = trimmed.lastIndexOf(".");
  if (dot <= 0 || dot === trimmed.length - 1) {
    return null;
  }
  const cleaned: string = trimmed
    .slice(dot + 1)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, MAX_EXTENSION_LENGTH);
  return cleaned.length === 0 ? null : `.${cleaned}`;
}

function hasMultipartContentType(request: Request): boolean {
  const contentType: string | null = request.headers.get("content-type");
  if (contentType === null) {
    return false;
  }
  const mediaType: string =
    contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === MULTIPART_MEDIA_TYPE;
}

// POST /api/uploads
export const POST: APIHandler = async (
  event: APIEvent,
): Promise<Response> => {
  const request: Request = event.request;

  const user: AuthUser | null = await currentUser();
  if (user === null) {
    return unauthorized();
  }
  if (isCrossOrigin(request)) {
    return jsonError("Cross-origin requests are not allowed.", 403);
  }
  if (!hasMultipartContentType(request)) {
    return jsonError("Expected a multipart upload.", 415);
  }

  const uploadLimit: RateLimitResult = await checkRateLimit(
    `message:uploads:create:${user.id}`,
    30,
    60,
  );
  if (!uploadLimit.allowed) {
    return tooManyRequests(uploadLimit.retryAfterSeconds);
  }

  const contentLength: string | null = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared: number = Number(contentLength);
    if (
      Number.isFinite(declared) &&
      declared > MAX_UPLOAD_BYTES + MAX_MULTIPART_OVERHEAD_BYTES
    ) {
      return jsonError("The file must be 5 MB or smaller.", 413);
    }
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Invalid upload payload.", 400);
  }

  const entry: FormDataEntryValue | null = form.get("file");
  if (!(entry instanceof File)) {
    return jsonError("A file is required.", 400);
  }
  if (entry.size === 0) {
    return jsonError("The file is empty.", 400);
  }
  if (entry.size > MAX_UPLOAD_BYTES) {
    return jsonError("The file must be 5 MB or smaller.", 400);
  }

  const mimeType: string = entry.type.trim().toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return jsonError("This file type is not supported.", 400);
  }

  const originalName: string =
    entry.name.length === 0 ? FALLBACK_NAME : entry.name;
  const name: string = sanitizeName(originalName);
  const extension: string | null = extensionOf(originalName);
  const storageKey: string = `${user.id}/${randomUUID()}${extension ?? ""}`;
  const bytes: Uint8Array = new Uint8Array(await entry.arrayBuffer());

  try {
    await putObject(storageKey, bytes, mimeType);
  } catch {
    return jsonError("The file could not be stored.", 500);
  }

  let upload: {
    id: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    extension: string | null;
  };
  try {
    upload = await prisma.upload.create({
      data: {
        userId: user.id,
        storageKey: storageKey,
        name: name,
        mimeType: mimeType,
        sizeBytes: entry.size,
        extension: extension === null ? null : extension.slice(1).toUpperCase(),
      },
      select: {
        id: true,
        name: true,
        mimeType: true,
        sizeBytes: true,
        extension: true,
      },
    });
  } catch {
    try {
      await deleteObject(storageKey);
    } catch {
      console.error(
        "Upload cleanup failed after a metadata insert error; the object may remain in storage.",
      );
    }
    return jsonError("The file could not be stored.", 500);
  }

  const dto: UploadDTO = {
    id: upload.id,
    url: `/api/uploads/${upload.id}`,
    name: upload.name,
    mimeType: upload.mimeType,
    sizeBytes: upload.sizeBytes,
    extension: upload.extension,
  };
  return noStoreJson(dto, { status: 201 });
};
