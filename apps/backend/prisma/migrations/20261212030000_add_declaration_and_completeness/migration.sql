-- Epic 4 (declaration) and Story 6.5 (completeness dismissals).

-- CreateEnum
CREATE TYPE "CoverAnswer" AS ENUM ('YES', 'NO', 'UNSURE');

-- CreateTable
CREATE TABLE "declarations" (
    "user_id" TEXT NOT NULL,
    "health_cover" "CoverAnswer",
    "health_cover_at" TIMESTAMP(3),
    "term_cover" "CoverAnswer",
    "term_cover_at" TIMESTAMP(3),
    "saved_minor" BIGINT,
    "saved_at" TIMESTAMP(3),
    "obligations_at" TIMESTAMP(3),
    "stale_dismissed_at" TIMESTAMP(3),
    "offer_dismissed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "declarations_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "declared_obligations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "declared_obligations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "completeness_dismissals" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "dismissed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "completeness_dismissals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "declared_obligations_user_id_idx" ON "declared_obligations"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "completeness_dismissals_user_id_period_key_key" ON "completeness_dismissals"("user_id", "period_key");

-- Money is integer paise: a saved amount may be 0 (a stated fact), an
-- obligation must be a positive amount.
ALTER TABLE "declarations" ADD CONSTRAINT "declarations_saved_nonnegative" CHECK ("saved_minor" IS NULL OR "saved_minor" >= 0);
ALTER TABLE "declared_obligations" ADD CONSTRAINT "declared_obligations_amount_positive" CHECK ("amount_minor" > 0);

-- AddForeignKey
ALTER TABLE "declarations" ADD CONSTRAINT "declarations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "declared_obligations" ADD CONSTRAINT "declared_obligations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "completeness_dismissals" ADD CONSTRAINT "completeness_dismissals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
