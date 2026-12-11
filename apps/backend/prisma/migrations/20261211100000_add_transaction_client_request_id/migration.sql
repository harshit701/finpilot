-- Idempotency key for transaction creation: a double click or a retried
-- request carries the same key and so produces one row, not two. Nulls are
-- distinct in a Postgres unique index, so entries without a key are unaffected.
ALTER TABLE "transactions" ADD COLUMN "client_request_id" TEXT;

CREATE UNIQUE INDEX "transactions_user_id_client_request_id_key"
  ON "transactions"("user_id", "client_request_id");
