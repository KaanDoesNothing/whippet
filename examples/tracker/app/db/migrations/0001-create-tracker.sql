-- Written by whippet make:migration from the models. Read it before applying it: whippet db migrate.
--   create table teams
--   create table projects
--   create table people
--   create table issues
--   create table comments
--   create table labels
--   create table issueLabels
--   create table members

CREATE TABLE "teams" (
  "id" INTEGER PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);
CREATE UNIQUE INDEX "teams_slug_unique" ON "teams" ("slug");
CREATE TABLE "projects" (
  "id" INTEGER PRIMARY KEY,
  "teamId" INTEGER NOT NULL,
  "key" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  CONSTRAINT "projects_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "projects_key_unique" ON "projects" ("key");
CREATE INDEX "projects_teamId_index" ON "projects" ("teamId");
CREATE TABLE "people" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'en',
  "digest" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);
CREATE UNIQUE INDEX "people_email_unique" ON "people" ("email");
CREATE TABLE "issues" (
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
CREATE UNIQUE INDEX "issues_projectId_number_unique" ON "issues" ("projectId", "number");
CREATE INDEX "issues_projectId_status_updatedAt_index" ON "issues" ("projectId", "status", "updatedAt");
CREATE INDEX "issues_assigneeId_index" ON "issues" ("assigneeId");
CREATE INDEX "issues_teamId_index" ON "issues" ("teamId");
CREATE INDEX "issues_authorId_index" ON "issues" ("authorId");
CREATE TABLE "comments" (
  "id" INTEGER PRIMARY KEY,
  "issueId" INTEGER NOT NULL,
  "authorId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "fileKey" TEXT,
  "fileName" TEXT,
  "fileType" TEXT,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  CONSTRAINT "comments_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issues" ("id") ON DELETE CASCADE,
  CONSTRAINT "comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "people" ("id") ON DELETE CASCADE
);
CREATE INDEX "comments_issueId_createdAt_index" ON "comments" ("issueId", "createdAt");
CREATE INDEX "comments_authorId_index" ON "comments" ("authorId");
CREATE TABLE "labels" (
  "id" INTEGER PRIMARY KEY,
  "projectId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "color" TEXT NOT NULL,
  CONSTRAINT "labels_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "labels_projectId_name_unique" ON "labels" ("projectId", "name");
CREATE TABLE "issueLabels" (
  "id" INTEGER PRIMARY KEY,
  "issueId" INTEGER NOT NULL,
  "labelId" INTEGER NOT NULL,
  CONSTRAINT "issueLabels_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issues" ("id") ON DELETE CASCADE,
  CONSTRAINT "issueLabels_labelId_fkey" FOREIGN KEY ("labelId") REFERENCES "labels" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "issueLabels_issueId_labelId_unique" ON "issueLabels" ("issueId", "labelId");
CREATE INDEX "issueLabels_labelId_index" ON "issueLabels" ("labelId");
CREATE TABLE "members" (
  "id" INTEGER PRIMARY KEY,
  "teamId" INTEGER NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL CONSTRAINT "members_role_check" CHECK ("role" IN ('owner', 'member', 'viewer')),
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  CONSTRAINT "members_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams" ("id") ON DELETE CASCADE,
  CONSTRAINT "members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "people" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "members_teamId_userId_unique" ON "members" ("teamId", "userId");
CREATE INDEX "members_userId_index" ON "members" ("userId");

-- whippet:down
-- review: dropping members deletes its rows.
DROP TABLE "members";
-- review: dropping issueLabels deletes its rows.
DROP TABLE "issueLabels";
-- review: dropping labels deletes its rows.
DROP TABLE "labels";
-- review: dropping comments deletes its rows.
DROP TABLE "comments";
-- review: dropping issues deletes its rows.
DROP TABLE "issues";
-- review: dropping people deletes its rows.
DROP TABLE "people";
-- review: dropping projects deletes its rows.
DROP TABLE "projects";
-- review: dropping teams deletes its rows.
DROP TABLE "teams";
