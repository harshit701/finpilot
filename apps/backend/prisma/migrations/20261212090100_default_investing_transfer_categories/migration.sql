-- Story 10.1: every existing account gets one Investments and one Transfers
-- category. Skipped for anyone who already has that default, or a category
-- of the same type and name, so running it twice adds nothing.
INSERT INTO "categories" ("id", "user_id", "name", "name_key", "type", "icon", "default_key", "created_at", "updated_at")
SELECT gen_random_uuid()::text, u."id", d."name", d."name_key", d."type"::"CategoryType", d."icon", d."default_key", NOW(), NOW()
FROM "users" u
CROSS JOIN (VALUES
  ('Investments', 'investments', 'INVESTING', '📈', 'investments'),
  ('Transfers', 'transfers', 'TRANSFER', '🔀', 'transfers')
) AS d("name", "name_key", "type", "icon", "default_key")
WHERE NOT EXISTS (
  SELECT 1 FROM "categories" c
  WHERE c."user_id" = u."id"
    AND (c."default_key" = d."default_key"
      OR (c."type" = d."type"::"CategoryType" AND c."name_key" = d."name_key"))
);
