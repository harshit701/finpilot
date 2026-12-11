-- Epic 5, sprint 12: row validation state, duplicate detection and grouping.

-- AlterTable
ALTER TABLE "import_rows" ADD COLUMN     "auto_excluded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "duplicate_confidence" TEXT,
ADD COLUMN     "duplicate_of_row_id" TEXT,
ADD COLUMN     "duplicate_of_transaction_id" TEXT,
ADD COLUMN     "parsed_category_id" TEXT,
ADD COLUMN     "row_key" TEXT,
ADD COLUMN     "similarity_group" TEXT,
ADD COLUMN     "transaction_id" TEXT;

-- CreateTable
CREATE TABLE "duplicate_decisions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "row_key" TEXT NOT NULL,
    "matched_ref" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duplicate_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "duplicate_decisions_user_id_row_key_matched_ref_key" ON "duplicate_decisions"("user_id", "row_key", "matched_ref");

-- CreateIndex
CREATE INDEX "import_rows_import_id_similarity_group_idx" ON "import_rows"("import_id", "similarity_group");

-- CreateIndex
CREATE INDEX "import_rows_user_id_row_key_idx" ON "import_rows"("user_id", "row_key");

-- AddForeignKey
ALTER TABLE "duplicate_decisions" ADD CONSTRAINT "duplicate_decisions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
