import { z } from "zod";
import {
  currentUser,
  forbidden,
  unauthorized,
} from "../../../../../server/api";
import { canAccessConversation } from "../../../../../server/conversations";
import {
  checkRateLimit,
  tooManyRequests,
} from "../../../../../server/rateLimit";
import { getMessages, sendMessage } from "../../../../../server/messages";
import type { MessageDTO, MessagesResponse } from "../../../../../types/message";

const MAX_SEND_PAYLOAD_BYTES: number = 1048576;

const sendSchema = z
  .object({
    text: z.string().optional(),
    uploadIds: z.array(z.string().min(1)).max(5).optional(),
  })
  .strict();

// GET /api/conversations/[id]/messages
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const user = await currentUser();
  if (user === null) {
    return unauthorized();
  }
  const { id } = await context.params;

  const url: URL = new URL(request.url);
  const beforeRaw: string | null = url.searchParams.get("before");
  let before: Date | undefined = undefined;
  if (beforeRaw !== null) {
    const parsedDate: Date = new Date(beforeRaw);
    if (Number.isNaN(parsedDate.getTime())) {
      return Response.json({ error: "Invalid before cursor." }, { status: 400 });
    }
    before = parsedDate;
  }

  const response: MessagesResponse | null = await getMessages(user.id, id, before);
  if (response === null) {
    return forbidden();
  }
  return Response.json(response);
}

// POST /api/conversations/[id]/messages
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const user = await currentUser();
  if (user === null) {
    return unauthorized();
  }

  const sendLimit = await checkRateLimit(
    `message:messages:send:${user.id}`,
    120,
    60,
  );
  if (!sendLimit.allowed) {
    return tooManyRequests(sendLimit.retryAfterSeconds);
  }

  const { id } = await context.params;

  const contentLength: string | null = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared: number = Number(contentLength);
    if (Number.isFinite(declared) && declared > MAX_SEND_PAYLOAD_BYTES) {
      return Response.json(
        { error: "Message payload is too large." },
        { status: 413 },
      );
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid message payload." }, { status: 400 });
  }
  const candidate: { uploadIds?: unknown } = body as { uploadIds?: unknown };
  if (Array.isArray(candidate.uploadIds) && candidate.uploadIds.length > 5) {
    return Response.json(
      { error: "A message can include at most 5 attachments." },
      { status: 400 },
    );
  }
  const parsed = sendSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid message payload." }, { status: 400 });
  }

  const allowed: boolean = await canAccessConversation(user.id, id);
  if (!allowed) {
    return forbidden();
  }

  const message: MessageDTO | null = await sendMessage(
    user.id,
    id,
    parsed.data.text ?? "",
    parsed.data.uploadIds ?? [],
  );
  if (message === null) {
    return Response.json(
      { error: "Message could not be sent. Check the text and attachments." },
      { status: 400 },
    );
  }
  return Response.json({ message: message }, { status: 201 });
}
