-- Story 12.3 (Epic 12 Phase A, behind FEATURE_STATEMENT_DECODER): statement
-- codes with no explanation yet. Holds the code only, never a person's data.
-- The explanations themselves are content-store rows, seeded at start-up.
--
-- Rollback (documented, not automatic):
--   DROP TABLE "decoder_unknown_codes";

-- CreateTable
CREATE TABLE "decoder_unknown_codes" (
    "code" TEXT NOT NULL,
    "seen_count" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decoder_unknown_codes_pkey" PRIMARY KEY ("code")
);

