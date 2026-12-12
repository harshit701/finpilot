-- Epic 5, sprint 11: upload sessions, staged rows and saved column mappings.
-- Nothing here is a transaction; rows only become transactions on commit.

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('UPLOADED', 'MAPPED', 'PREVIEWED', 'COMMITTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('READY', 'NEEDS_ATTENTION', 'UNUSABLE', 'EXCLUDED', 'SUSPECTED_DUPLICATE', 'CONFIRMED_NOT_DUPLICATE');

-- CreateTable
CREATE TABLE "imports" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_format" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'UPLOADED',
    "headers" JSONB NOT NULL,
    "notices" JSONB NOT NULL DEFAULT '[]',
    "source_fingerprint" TEXT NOT NULL,
    "detection" JSONB NOT NULL,
    "column_mapping" JSONB,
    "row_count" INTEGER NOT NULL,
    "date_range_start" DATE,
    "date_range_end" DATE,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "committed_at" TIMESTAMP(3),
    "reversed_at" TIMESTAMP(3),

    CONSTRAINT "imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_rows" (
    "id" TEXT NOT NULL,
    "import_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "source_row" INTEGER NOT NULL,
    "raw_data" JSONB NOT NULL,
    "parsed_date" DATE,
    "parsed_amount_minor" BIGINT,
    "parsed_direction" "TransactionDirection",
    "parsed_description" TEXT,
    "row_status" "ImportRowStatus" NOT NULL DEFAULT 'NEEDS_ATTENTION',
    "problem_reason" TEXT,

    CONSTRAINT "import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_mappings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "source_fingerprint" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "imports_user_id_status_idx" ON "imports"("user_id", "status");

-- CreateIndex
CREATE INDEX "imports_user_id_uploaded_at_idx" ON "imports"("user_id", "uploaded_at");

-- CreateIndex
CREATE INDEX "import_rows_import_id_position_idx" ON "import_rows"("import_id", "position");

-- CreateIndex
CREATE INDEX "import_rows_import_id_row_status_idx" ON "import_rows"("import_id", "row_status");

-- CreateIndex
CREATE INDEX "import_rows_user_id_idx" ON "import_rows"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "saved_mappings_user_id_source_fingerprint_key" ON "saved_mappings"("user_id", "source_fingerprint");

-- AddForeignKey
ALTER TABLE "imports" ADD CONSTRAINT "imports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_mappings" ADD CONSTRAINT "saved_mappings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
