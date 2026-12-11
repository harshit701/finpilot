-- Epic 8 goals, plus the activity timestamps from Story 9.7.
--
-- Rollback (documented, not automatic):
--   DROP TABLE "goals"; DROP TYPE "GoalStatus";
--   ALTER TABLE "users" DROP COLUMN "last_login_at", DROP COLUMN "last_transaction_at";

-- CreateEnum
CREATE TYPE "GoalStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'ABANDONED');

-- Activity timestamps for later re-engagement; nullable so existing rows need nothing.
ALTER TABLE "users" ADD COLUMN "last_login_at" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "last_transaction_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "goals" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "target_amount_minor" BIGINT NOT NULL,
    "saved_amount_minor" BIGINT NOT NULL DEFAULT 0,
    "target_date" DATE,
    "note" TEXT,
    "status" "GoalStatus" NOT NULL DEFAULT 'ACTIVE',
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "goals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "goals_target_amount_positive" CHECK ("target_amount_minor" > 0),
    CONSTRAINT "goals_saved_amount_non_negative" CHECK ("saved_amount_minor" >= 0)
);

-- CreateIndex
CREATE INDEX "goals_user_id_status_idx" ON "goals"("user_id", "status");

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
