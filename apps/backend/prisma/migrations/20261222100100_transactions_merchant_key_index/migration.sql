-- Story 12.1: lookups by merchant key. Built CONCURRENTLY, alone in its own
-- migration, so it does not block writes to transactions.
--
-- Rollback (documented, not automatic):
--   DROP INDEX CONCURRENTLY "transactions_user_id_merchant_key_idx";

-- CreateIndex
CREATE INDEX CONCURRENTLY "transactions_user_id_merchant_key_idx" ON "transactions"("user_id", "merchant_key");
