import type { APIEvent, APIHandler } from "filesystem-routing/api";
import {
  currentUser,
  idParam,
  jsonError,
  unauthorized,
} from "../../../server/api";
import { prisma } from "../../../server/db";
import {
  driver,
  getObject,
  objectExists,
  signedUrl,
  type StorageDriver,
} from "../../../server/storage";
import type { AuthUser } from "../../../server/user";

const SIGNED_URL_EXPIRY_SECONDS: number = 60;
const SVG_MIME_TYPE: string = "image/svg+xml";
const SVG_CONTENT_SECURITY_POLICY: string =
  "default-src 'none'; style-src 'unsafe-inline'; sandbox";

function fileNotFound(): Response {
  return jsonError("File not found.", 404);
}

/**
 * Proxy stored bytes. SVG responses always take this path, whatever the
 * driver, so the sandbox CSP applies to the document the browser parses.
 */
function fileResponse(
  mimeType: string,
  bytes: Uint8Array,
): Response {
  const buffer: ArrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const headers: Headers = new Headers({
    "content-type": mimeType,
    "content-length": String(buffer.byteLength),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  if (mimeType === SVG_MIME_TYPE) {
    headers.set("content-security-policy", SVG_CONTENT_SECURITY_POLICY);
  }
  return new Response(buffer, { status: 200, headers: headers });
}

// GET /api/uploads/[id]
export const GET: APIHandler = async (
  event: APIEvent,
): Promise<Response> => {
  const user: AuthUser | null = await currentUser();
  if (user === null) {
    return unauthorized();
  }
  const uploadId: string | null = idParam(event);
  if (uploadId === null) {
    return fileNotFound();
  }

  const upload = await prisma.upload.findUnique({
    where: { id: uploadId },
    select: {
      id: true,
      userId: true,
      storageKey: true,
      mimeType: true,
      attachments: {
        select: { message: { select: { conversationId: true } } },
      },
    },
  });
  if (upload === null) {
    return fileNotFound();
  }

  let allowed: boolean = upload.userId === user.id;
  if (!allowed) {
    const conversationIds: string[] = upload.attachments.map(
      (row): string => row.message.conversationId,
    );
    if (conversationIds.length > 0) {
      const participant = await prisma.conversationParticipant.findFirst({
        where: {
          userId: user.id,
          leftAt: null,
          conversationId: { in: conversationIds },
        },
        select: { conversationId: true },
      });
      allowed = participant !== null;
    }
  }
  if (!allowed) {
    return jsonError("You do not have access to this file.", 403);
  }

  let activeDriver: StorageDriver;
  let exists: boolean;
  try {
    activeDriver = driver();
    exists = await objectExists(upload.storageKey);
  } catch {
    return jsonError("The file could not be read.", 500);
  }
  if (!exists) {
    return fileNotFound();
  }

  if (activeDriver === "supabase" && upload.mimeType !== SVG_MIME_TYPE) {
    let location: string | null;
    try {
      location = await signedUrl(
        upload.storageKey,
        SIGNED_URL_EXPIRY_SECONDS,
      );
    } catch {
      return jsonError("The file could not be read.", 500);
    }
    if (location === null) {
      return fileNotFound();
    }
    const headers: Headers = new Headers({
      location: location,
      "cache-control": "no-store",
    });
    return new Response(null, { status: 302, headers: headers });
  }

  let bytes: Uint8Array | null;
  try {
    bytes = await getObject(upload.storageKey);
  } catch {
    return jsonError("The file could not be read.", 500);
  }
  if (bytes === null) {
    return fileNotFound();
  }
  return fileResponse(upload.mimeType, bytes);
};
