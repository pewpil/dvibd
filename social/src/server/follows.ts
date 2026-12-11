import { formAction } from "@solidjs/router";
import { respond } from "@solidjs/web";
import type { FollowResult } from "../types/social";
import { getSessionUser } from "./auth";
import { prisma } from "./db";
import { fail } from "./fail";
import { isStaleRecordError } from "./prismaErrors";
import { followIntentSchema, handleSchema } from "./schemas";
import type { AuthUser } from "./user";

function formText(form: FormData, name: string): string {
  const value: FormDataEntryValue | null = form.get(name);
  return typeof value === "string" ? value : "";
}

export const setFollow = formAction(async (form: FormData): Promise<
  FollowResult
> => {
  "use server";
  const viewer: AuthUser | null = await getSessionUser();
  if (viewer === null) {
    return fail("You need to be signed in to follow people.");
  }
  const parsedHandle = handleSchema.safeParse(formText(form, "handle"));
  if (!parsedHandle.success) {
    return fail("A profile handle is required.");
  }
  const parsedIntent = followIntentSchema.safeParse(formText(form, "intent"));
  if (!parsedIntent.success) {
    return fail("That follow action is not supported.");
  }
  const handle: string = parsedHandle.data;
  const intent: "follow" | "unfollow" = parsedIntent.data;
  const target: { id: string } | null = await prisma.user.findFirst({
    where: { username: { equals: handle, mode: "insensitive" } },
    select: { id: true },
  });
  if (target === null) {
    return fail("That account could not be found.");
  }
  if (target.id === viewer.id) {
    return fail("You cannot follow yourself.");
  }
  try {
    if (intent === "follow") {
      await prisma.follow.createMany({
        data: [{ followerId: viewer.id, followeeId: target.id }],
        skipDuplicates: true,
      });
    } else {
      await prisma.follow.deleteMany({
        where: { followerId: viewer.id, followeeId: target.id },
      });
    }
  } catch (error: unknown) {
    if (isStaleRecordError(error)) {
      return fail("That account could not be found.");
    }
    throw error;
  }
  return respond<FollowResult>(
    { ok: true, following: intent === "follow" },
    {
      revalidate: [
        "socialProfilePage",
        "socialFeed",
        "socialSuggestedProfiles",
      ],
    },
  );
}, "socialSetFollow");
