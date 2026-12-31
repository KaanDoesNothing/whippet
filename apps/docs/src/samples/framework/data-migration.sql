-- app/db/migrations/0001-create-teams-users-posts.sql
-- Written by whippet make:migration from the models. Read it before applying it: whippet db migrate.
--   create table teams
--   create table users
--   create table posts

CREATE TABLE "teams" (
  "id" INTEGER PRIMARY KEY,
  "name" TEXT NOT NULL
);
CREATE TABLE "users" (
  "id" INTEGER PRIMARY KEY,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "bio" TEXT,
  "role" TEXT NOT NULL DEFAULT 'member' CONSTRAINT "users_role_check" CHECK ("role" IN ('member', 'admin')),
  "teamId" INTEGER,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  "deletedAt" TEXT,
  CONSTRAINT "users_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams" ("id") ON DELETE SET NULL
);
CREATE UNIQUE INDEX "users_email_unique" ON "users" ("email");
CREATE INDEX "users_teamId_index" ON "users" ("teamId");
CREATE TABLE "posts" (
  "id" INTEGER PRIMARY KEY,
  "userId" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "published" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  CONSTRAINT "posts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE
);
CREATE INDEX "posts_userId_index" ON "posts" ("userId");

-- whippet:down
-- review: dropping posts deletes its rows.
DROP TABLE "posts";
-- review: dropping users deletes its rows.
DROP TABLE "users";
-- review: dropping teams deletes its rows.
DROP TABLE "teams";
