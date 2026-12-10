-- CreateEnum
CREATE TYPE "CategoryType" AS ENUM ('EXPENSE', 'INCOME');

-- CreateEnum
CREATE TYPE "TransactionDirection" AS ENUM ('EXPENSE', 'INCOME');

-- CreateTable
CREATE TABLE "categories" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "type" "CategoryType" NOT NULL,
    "icon" TEXT,
    "colour" TEXT,
    "default_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "category_id" TEXT,
    "direction" "TransactionDirection" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "txn_date" DATE NOT NULL,
    "merchant" TEXT,
    "note" TEXT,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "categories_user_id_type_idx" ON "categories"("user_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "categories_user_id_type_name_key_key" ON "categories"("user_id", "type", "name_key");

-- CreateIndex
CREATE INDEX "transactions_user_id_txn_date_idx" ON "transactions"("user_id", "txn_date");

-- CreateIndex
CREATE INDEX "transactions_user_id_category_id_idx" ON "transactions"("user_id", "category_id");

-- CreateIndex
CREATE INDEX "transactions_user_id_direction_idx" ON "transactions"("user_id", "direction");

-- Money is always positive integer paise; direction carries the sign.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_amount_positive" CHECK ("amount_minor" > 0);

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing accounts get the starting categories (new accounts get them at registration).
INSERT INTO "categories" ("id", "user_id", "name", "name_key", "type", "icon", "default_key", "updated_at")
SELECT gen_random_uuid()::text, u."id", d.name, lower(d.name), d.type::"CategoryType", d.icon, d.key, CURRENT_TIMESTAMP
FROM "users" u
CROSS JOIN (VALUES
  ('Food & dining','EXPENSE','🍽️','food_dining'),
  ('Groceries','EXPENSE','🛒','groceries'),
  ('Transport','EXPENSE','🚌','transport'),
  ('Rent','EXPENSE','🏠','rent'),
  ('Bills & utilities','EXPENSE','💡','bills_utilities'),
  ('Shopping','EXPENSE','🛍️','shopping'),
  ('Health','EXPENSE','🩺','health'),
  ('Education','EXPENSE','📚','education'),
  ('Entertainment','EXPENSE','🎬','entertainment'),
  ('Travel','EXPENSE','✈️','travel'),
  ('Insurance','EXPENSE','🛡️','insurance'),
  ('Loans & EMIs','EXPENSE','🏦','loans_emis'),
  ('Subscriptions','EXPENSE','🔁','subscriptions'),
  ('Personal care','EXPENSE','🧴','personal_care'),
  ('Gifts & donations','EXPENSE','🎁','gifts_donations'),
  ('Other','EXPENSE','🏷️','other_expense'),
  ('Salary','INCOME','💼','salary'),
  ('Business','INCOME','🧾','business'),
  ('Other income','INCOME','➕','other_income')
) AS d(name, type, icon, key);
