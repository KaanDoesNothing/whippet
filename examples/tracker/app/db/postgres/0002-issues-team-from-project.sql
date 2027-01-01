-- Written by whippet make:migration from the models. Read it before applying it: whippet db migrate.
--   drop column issues.teamId
--   change foreign keys of issues
--   change indexes of issues

ALTER TABLE "issues" DROP CONSTRAINT "issues_teamId_fkey";
DROP INDEX "issues_teamId_index";
ALTER TABLE "issues" DROP COLUMN "teamId";

-- whippet:down
-- Rows already in issues get the team of their project back.
ALTER TABLE "issues" ADD COLUMN "teamId" INTEGER;
UPDATE "issues" SET "teamId" = p."teamId" FROM "projects" p WHERE p."id" = "issues"."projectId";
ALTER TABLE "issues" ALTER COLUMN "teamId" SET NOT NULL;
ALTER TABLE "issues" ADD CONSTRAINT "issues_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams" ("id") ON DELETE CASCADE;
CREATE INDEX "issues_teamId_index" ON "issues" ("teamId");
