-- Epic 7: content store, education read state, observation dismissals.

CREATE TABLE "education_content" (
    "content_key" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "content_group" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "body_template" TEXT NOT NULL,
    "reviewed_against_tone_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "education_content_pkey" PRIMARY KEY ("content_key")
);

CREATE TABLE "education_deliveries" (
    "user_id" TEXT NOT NULL,
    "content_key" TEXT NOT NULL,
    "content_version" INTEGER NOT NULL,
    "first_shown_at" TIMESTAMP(3) NOT NULL,
    "last_shown_at" TIMESTAMP(3) NOT NULL,
    "shown_count" INTEGER NOT NULL DEFAULT 1,
    "dismissed_at" TIMESTAMP(3),

    CONSTRAINT "education_deliveries_pkey" PRIMARY KEY ("user_id","content_key")
);

CREATE TABLE "observation_dismissals" (
    "user_id" TEXT NOT NULL,
    "observation_key" TEXT NOT NULL,
    "dismissed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "observation_dismissals_pkey" PRIMARY KEY ("user_id","observation_key")
);

ALTER TABLE "education_deliveries"
  ADD CONSTRAINT "education_deliveries_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "observation_dismissals"
  ADD CONSTRAINT "observation_dismissals_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
