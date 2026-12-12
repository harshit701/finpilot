-- Story 10.1: two more category kinds. A new enum value cannot be used in
-- the transaction that adds it, so the defaults are inserted in the next
-- migration.
ALTER TYPE "CategoryType" ADD VALUE IF NOT EXISTS 'INVESTING';
ALTER TYPE "CategoryType" ADD VALUE IF NOT EXISTS 'TRANSFER';
