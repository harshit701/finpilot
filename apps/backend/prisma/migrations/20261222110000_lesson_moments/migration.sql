-- Story 12.7 (Epic 12 Phase A, behind FEATURE_TIMELY_LESSONS): lessons shown
-- at the moment the person's data made them relevant, and "This helped".
--
-- Rollback (documented, not automatic):
--   DROP TABLE "lesson_feedback";
--   DROP TABLE "lesson_moments";

-- CreateTable
CREATE TABLE "lesson_moments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "content_key" TEXT NOT NULL,
    "content_version" INTEGER NOT NULL,
    "trigger" TEXT NOT NULL,
    "shown_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_moments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_feedback" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "content_key" TEXT NOT NULL,
    "content_version" INTEGER NOT NULL,
    "helped" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lesson_moments_user_id_shown_at_idx" ON "lesson_moments"("user_id", "shown_at");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_feedback_user_id_content_key_content_version_key" ON "lesson_feedback"("user_id", "content_key", "content_version");

-- AddForeignKey
ALTER TABLE "lesson_moments" ADD CONSTRAINT "lesson_moments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_feedback" ADD CONSTRAINT "lesson_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

