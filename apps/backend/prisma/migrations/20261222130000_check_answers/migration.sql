-- Story 12.8 (Epic 12 Phase A, behind FEATURE_LESSON_CHECKS): answers to the
-- optional questions after a lesson, and when each comes back for review.
-- The question wording itself is content-store rows, seeded at start-up.
--
-- Rollback (documented, not automatic):
--   DROP TABLE "check_answers";

-- CreateTable
CREATE TABLE "check_answers" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "question_key" TEXT NOT NULL,
    "question_version" INTEGER NOT NULL,
    "choice" TEXT NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "interval" TEXT NOT NULL,
    "answered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "next_due_on" DATE NOT NULL,

    CONSTRAINT "check_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "check_answers_user_id_question_key_answered_at_idx" ON "check_answers"("user_id", "question_key", "answered_at");

-- AddForeignKey
ALTER TABLE "check_answers" ADD CONSTRAINT "check_answers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

