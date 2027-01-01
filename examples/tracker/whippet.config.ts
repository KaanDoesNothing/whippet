import { defineConfig } from "whippet-lang/config";
import { policyData } from "whippet-lang/accounts";
import { defineBlueprints, sql } from "whippet-lang/data";
import { postgresSessionStore, sqliteSessionStore } from "whippet-lang/session";
import { accounts } from "./app/accounts";
import db, { database } from "./app/db";
import { SITE_URL } from "./app/site";
import { uploads } from "./app/uploads";
import { issuesPolicy } from "./app/policies";

const redis = Bun.env.REDIS_URL;

// The tracker: accounts, teams, projects and issues, live editing, notifications and a streamed dashboard.
// Whippet is an experiment; see README.md.
export default defineConfig({
  // At least 32 random bytes, kept out of the source.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  tailwind: { input: "app/tailwind.css" },
  colorMode: true,
  toasts: true,
  // Sessions next to the accounts, in the SQLite file or Postgres: signing out ends a session at once, everywhere.
  session: {
    store: db.dialect === "postgres" ? postgresSessionStore(db) : sqliteSessionStore(database.sqlite),
    maxAge: "8h",
    rolling: true,
  },
  site: { url: SITE_URL, robots: { rules: [{ userAgent: "*", disallow: ["/"] }] } },
  // Messages stay in the outbox (DevTools, Emails) until WHIPPET_EMAIL_TRANSPORT is set.
  email: { from: "Tracker <tracker@example.com>", transport: Bun.env.WHIPPET_EMAIL_TRANSPORT ?? "test" },
  accounts,
  i18n: { locales: ["en", "de"], defaultLocale: "en", detect: true },
  // Jobs: in memory under `whippet dev`, SQLite in production, Redis across machines.
  jobs: redis === undefined ? true : { backend: "redis", url: redis },
  // The inbox in the header: a table next to the accounts, in the SQLite file or Postgres (decision 0900).
  notifications: { database: db.dialect === "postgres" ? db : database },
  // Live updates reach every worker through Redis when REDIS_URL is set; one process otherwise.
  ...(redis === undefined ? {} : { realtime: { broker: "redis" as const } }),
  uploads: {
    storage: uploads,
    maxFileSize: "4mb",
    types: ["image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain"],
  },
  // The weekly digest, Monday at 07:00 server time.
  scheduledTasks: { "0 7 * * mon": ["digest"] },
  health: true,
  securityHeaders: {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        // Development inlines component styles; a build links them as files.
        "style-src": ["'self'", "'unsafe-inline'"],
        "img-src": ["'self'", "data:"],
        "object-src": ["'none'"],
        "base-uri": ["'none'"],
        "form-action": ["'self'"],
        "frame-ancestors": ["'none'"],
      },
    },
  },
  // A JSON API for issues at /api/issues, for scripts with an API token. Every request checks the issues policy.
  blueprints: defineBlueprints({
    data: db,
    models: {
      issues: {
        actions: ["list", "show", "update"],
        filters: ["projectId", "status", "priority", "assigneeId"],
        sort: ["createdAt", "updatedAt", "number"],
        fields: ["projectId", "number", "title", "body", "status", "priority", "assigneeId", "createdAt", "updatedAt"],
        writable: ["title", "body", "status", "priority"],
        // Only the projects of the user's teams, in SQL, so pages stay full: what the issues policy loaded.
        scope: (ctx) => {
          const projects = [...(policyData(ctx, issuesPolicy)?.projectTeams.keys() ?? [])];
          return projects.length === 0 ? sql`1 = 0` : { projectId: projects };
        },
      },
    },
  }),
});
