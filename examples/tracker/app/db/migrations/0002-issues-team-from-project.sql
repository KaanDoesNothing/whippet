-- whippet:rebuild
-- Written by whippet make:migration from the models. Read it before applying it: whippet db migrate.
--   drop column issues.teamId
--   change foreign keys of issues

-- issues is rebuilt: SQLite cannot change or drop a column in place.
CREATE TABLE "_whippet_new_issues" (
  "id" INTEGER PRIMARY KEY,
  "projectId" INTEGER NOT NULL,
  "number" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'open' CONSTRAINT "issues_status_check" CHECK ("status" IN ('open', 'closed')),
  "priority" TEXT NOT NULL DEFAULT 'medium' CONSTRAINT "issues_priority_check" CHECK ("priority" IN ('low', 'medium', 'high')),
  "authorId" TEXT NOT NULL,
  "assigneeId" TEXT,
  "closedAt" TEXT,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  CONSTRAINT "issues_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects" ("id") ON DELETE CASCADE,
  CONSTRAINT "issues_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "people" ("id") ON DELETE CASCADE,
  CONSTRAINT "issues_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "people" ("id") ON DELETE SET NULL
);
INSERT INTO "_whippet_new_issues" ("id", "projectId", "number", "title", "body", "status", "priority", "authorId", "assigneeId", "closedAt", "createdAt", "updatedAt") SELECT "id", "projectId", "number", "title", "body", "status", "priority", "authorId", "assigneeId", "closedAt", "createdAt", "updatedAt" FROM "issues";
DROP TABLE "issues";
ALTER TABLE "_whippet_new_issues" RENAME TO "issues";
CREATE UNIQUE INDEX "issues_projectId_number_unique" ON "issues" ("projectId", "number");
CREATE INDEX "issues_projectId_status_updatedAt_index" ON "issues" ("projectId", "status", "updatedAt");
CREATE INDEX "issues_assigneeId_index" ON "issues" ("assigneeId");
CREATE INDEX "issues_authorId_index" ON "issues" ("authorId");

-- whippet:down
-- issues is rebuilt: SQLite cannot change or drop a column in place.
-- Rows already in issues get the team of their project back.
CREATE TABLE "_whippet_new_issues" (
  "id" INTEGER PRIMARY KEY,
  "teamId" INTEGER NOT NULL,
  "projectId" INTEGER NOT NULL,
  "number" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'open' CONSTRAINT "issues_status_check" CHECK ("status" IN ('open', 'closed')),
  "priority" TEXT NOT NULL DEFAULT 'medium' CONSTRAINT "issues_priority_check" CHECK ("priority" IN ('low', 'medium', 'high')),
  "authorId" TEXT NOT NULL,
  "assigneeId" TEXT,
  "closedAt" TEXT,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  CONSTRAINT "issues_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams" ("id") ON DELETE CASCADE,
  CONSTRAINT "issues_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects" ("id") ON DELETE CASCADE,
  CONSTRAINT "issues_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "people" ("id") ON DELETE CASCADE,
  CONSTRAINT "issues_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "people" ("id") ON DELETE SET NULL
);
INSERT INTO "_whippet_new_issues" ("id", "teamId", "projectId", "number", "title", "body", "status", "priority", "authorId", "assigneeId", "closedAt", "createdAt", "updatedAt") SELECT "id", (SELECT p."teamId" FROM "projects" p WHERE p."id" = "issues"."projectId"), "projectId", "number", "title", "body", "status", "priority", "authorId", "assigneeId", "closedAt", "createdAt", "updatedAt" FROM "issues";
DROP TABLE "issues";
ALTER TABLE "_whippet_new_issues" RENAME TO "issues";
CREATE UNIQUE INDEX "issues_projectId_number_unique" ON "issues" ("projectId", "number");
CREATE INDEX "issues_projectId_status_updatedAt_index" ON "issues" ("projectId", "status", "updatedAt");
CREATE INDEX "issues_assigneeId_index" ON "issues" ("assigneeId");
CREATE INDEX "issues_teamId_index" ON "issues" ("teamId");
CREATE INDEX "issues_authorId_index" ON "issues" ("authorId");
