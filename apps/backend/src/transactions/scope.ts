import type { Prisma } from '../generated/prisma/client';

/**
 * The one definition of "this user's live transactions". Every query that
 * reads transactions for a figure starts from it, so a soft-deleted row or
 * another user's row can never leak in.
 */
export function liveScope(userId: string): Prisma.TransactionWhereInput {
  return { userId, deletedAt: null };
}
