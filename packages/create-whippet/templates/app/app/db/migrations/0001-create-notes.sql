-- Written by whippet make:migration from the models. Read it before applying it: whippet db migrate.
--   create table notes

CREATE TABLE "notes" (
  "id" INTEGER PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);
CREATE INDEX "notes_userId_createdAt_index" ON "notes" ("userId", "createdAt");

-- whippet:down
-- review: dropping notes deletes its rows.
DROP TABLE "notes";
