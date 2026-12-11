import "server-only";
import type { Prisma } from "./generated/client.mts";
import { prisma } from "./db";
import { parseHashtags } from "./format";

export interface PostTagSyncResult {
  count: number;
}

/**
 * Replace a post's hashtag links with the tags named in its current text in
 * one interactive transaction: delete the old links, resolve every unique
 * tag in two bulk statements, then bulk-create the links. Callers keep
 * failures non-fatal: the post itself is already written.
 */
export async function syncPostTags(
  postId: string,
  text: string,
): Promise<PostTagSyncResult> {
  const names: string[] = parseHashtags(text);
  return await prisma.$transaction(
    async (tx: Prisma.TransactionClient): Promise<PostTagSyncResult> => {
      await tx.postTag.deleteMany({ where: { postId } });
      if (names.length === 0) {
        return { count: 0 };
      }
      await tx.tag.createMany({
        data: names.map((name: string) => ({ name })),
        skipDuplicates: true,
      });
      const tags: { id: string }[] = await tx.tag.findMany({
        where: { name: { in: names } },
        select: { id: true },
      });
      const created: { count: number } = await tx.postTag.createMany({
        data: tags.map((tag: { id: string }) => ({ postId, tagId: tag.id })),
        skipDuplicates: true,
      });
      return { count: created.count };
    },
  );
}
