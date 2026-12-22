-- Story 12.1 (Epic 12 Phase A, behind FEATURE_MERCHANT_MEMORY): merchant keys
-- on entries, where each category came from, and per-person merchant memory.
-- Both new transaction columns are nullable, so existing rows are untouched.
--
-- Rollback (documented, not automatic):
--   DROP TABLE "merchant_memories";
--   ALTER TABLE "transactions" DROP COLUMN "merchant_key", DROP COLUMN "category_source";
--   DROP TYPE "CategorySource";

-- CreateEnum
CREATE TYPE "CategorySource" AS ENUM ('USER', 'MEMORY', 'AI');

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "category_source" "CategorySource",
ADD COLUMN     "merchant_key" TEXT;

-- CreateTable
CREATE TABLE "merchant_memories" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "merchant_key" TEXT NOT NULL,
    "direction" "TransactionDirection" NOT NULL,
    "category_id" TEXT NOT NULL,
    "confirmations" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "merchant_memories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "merchant_memories_user_id_merchant_key_direction_key" ON "merchant_memories"("user_id", "merchant_key", "direction");

-- AddForeignKey
ALTER TABLE "merchant_memories" ADD CONSTRAINT "merchant_memories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
