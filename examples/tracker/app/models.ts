/**
 * The tracker's tables, each described once with `t` schemas. Change a model, then run
 * `bunx whippet make:migration` to write the migration that changes the table. Accounts (passwords, sessions,
 * tokens) live in the accounts store's own tables; `people` keeps the public part of each account (name and
 * email) so lists can load authors and assignees with `with(...)` instead of one lookup per row.
 */
import { t } from "elysia";
import { belongsTo, defineModel, hasMany, type RowOf } from "whippet-lang/data";

/** What someone may do in a team: owners manage members, members work on issues, viewers read and comment. */
export const ROLES = ["owner", "member", "viewer"] as const;
export type Role = (typeof ROLES)[number];

/** The public part of an account. `id` is the accounts system's user id. */
export const people = defineModel("people", {
  columns: {
    id: t.String({ maxLength: 64 }),
    name: t.String({ minLength: 1, maxLength: 100 }),
    email: t.String({ format: "email", maxLength: 254 }),
    locale: t.Optional(t.String({ maxLength: 10, default: "en" })),
    digest: t.Optional(t.Boolean({ default: true })),
  },
  timestamps: true,
  indexes: [{ columns: ["email"], unique: true }],
});

export const teams = defineModel("teams", {
  columns: {
    id: t.Integer(),
    slug: t.String({ minLength: 2, maxLength: 40, pattern: "^[a-z0-9-]+$" }),
    name: t.String({ minLength: 1, maxLength: 100 }),
  },
  timestamps: true,
  indexes: [{ columns: ["slug"], unique: true }],
  relations: { members: hasMany("members", "teamId"), projects: hasMany("projects", "teamId") },
});

export const members = defineModel("members", {
  columns: {
    id: t.Integer(),
    teamId: t.Integer(),
    userId: t.String({ maxLength: 64 }),
    role: t.UnionEnum(ROLES),
  },
  timestamps: true,
  indexes: [{ columns: ["teamId", "userId"], unique: true }, { columns: ["userId"] }],
  relations: {
    team: belongsTo("teams", "teamId", { onDelete: "cascade" }),
    person: belongsTo("people", "userId", { onDelete: "cascade" }),
  },
});

export const projects = defineModel("projects", {
  columns: {
    id: t.Integer(),
    teamId: t.Integer(),
    key: t.String({ minLength: 2, maxLength: 10, pattern: "^[A-Z][A-Z0-9]*$" }),
    name: t.String({ minLength: 1, maxLength: 100 }),
    description: t.Optional(t.String({ maxLength: 2000, default: "" })),
  },
  timestamps: true,
  indexes: [{ columns: ["key"], unique: true }],
  relations: {
    team: belongsTo("teams", "teamId", { onDelete: "cascade" }),
    issues: hasMany("issues", "projectId"),
    labels: hasMany("labels", "projectId"),
  },
});

export const STATUSES = ["open", "closed"] as const;
export const PRIORITIES = ["low", "medium", "high"] as const;
export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];

export const issues = defineModel("issues", {
  columns: {
    id: t.Integer(),
    // The project's team, copied here: authorization rules are synchronous and see only the row (app/policies.ts).
    teamId: t.Integer(),
    projectId: t.Integer(),
    number: t.Integer({ minimum: 1 }),
    title: t.String({ minLength: 1, maxLength: 200 }),
    body: t.Optional(t.String({ maxLength: 20_000, default: "" })),
    status: t.Optional(t.UnionEnum(STATUSES, { default: "open" })),
    priority: t.Optional(t.UnionEnum(PRIORITIES, { default: "medium" })),
    authorId: t.String({ maxLength: 64 }),
    assigneeId: t.Nullable(t.String({ maxLength: 64 })),
    closedAt: t.Nullable(t.Date()),
  },
  timestamps: true,
  indexes: [
    { columns: ["projectId", "number"], unique: true },
    { columns: ["projectId", "status", "updatedAt"] },
    { columns: ["assigneeId"] },
  ],
  relations: {
    team: belongsTo("teams", "teamId", { onDelete: "cascade" }),
    project: belongsTo("projects", "projectId", { onDelete: "cascade" }),
    author: belongsTo("people", "authorId", { onDelete: "cascade" }),
    assignee: belongsTo("people", "assigneeId", { onDelete: "set null" }),
    comments: hasMany("comments", "issueId"),
    labelLinks: hasMany("issueLabels", "issueId"),
  },
});

export const labels = defineModel("labels", {
  columns: {
    id: t.Integer(),
    projectId: t.Integer(),
    name: t.String({ minLength: 1, maxLength: 40 }),
    color: t.String({ pattern: "^#[0-9a-f]{6}$" }),
  },
  indexes: [{ columns: ["projectId", "name"], unique: true }],
  relations: { project: belongsTo("projects", "projectId", { onDelete: "cascade" }) },
});

export const issueLabels = defineModel("issueLabels", {
  columns: { id: t.Integer(), issueId: t.Integer(), labelId: t.Integer() },
  indexes: [{ columns: ["issueId", "labelId"], unique: true }, { columns: ["labelId"] }],
  relations: {
    issue: belongsTo("issues", "issueId", { onDelete: "cascade" }),
    label: belongsTo("labels", "labelId", { onDelete: "cascade" }),
  },
});

export const comments = defineModel("comments", {
  columns: {
    id: t.Integer(),
    issueId: t.Integer(),
    authorId: t.String({ maxLength: 64 }),
    body: t.String({ minLength: 1, maxLength: 10_000 }),
    fileKey: t.Nullable(t.String({ maxLength: 200 })),
    fileName: t.Nullable(t.String({ maxLength: 200 })),
    fileType: t.Nullable(t.String({ maxLength: 100 })),
  },
  timestamps: true,
  indexes: [{ columns: ["issueId", "createdAt"] }],
  relations: {
    issue: belongsTo("issues", "issueId", { onDelete: "cascade" }),
    author: belongsTo("people", "authorId", { onDelete: "cascade" }),
  },
});

export type Person = RowOf<typeof people>;
export type Team = RowOf<typeof teams>;
export type Member = RowOf<typeof members>;
export type Project = RowOf<typeof projects>;
export type Issue = RowOf<typeof issues>;
export type Label = RowOf<typeof labels>;
export type Comment = RowOf<typeof comments>;

export const models = { people, teams, members, projects, issues, labels, issueLabels, comments };
