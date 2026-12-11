-- Epic 5, sprint 13: link committed entries to their import, and keep the
-- commit result. Reversal soft-deletes the entries sharing an import id.

-- AlterTable
ALTER TABLE "imports" ADD COLUMN     "result" JSONB;

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "edited_since_import" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "import_id" TEXT;

-- CreateIndex
CREATE INDEX "transactions_import_id_idx" ON "transactions"("import_id");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
