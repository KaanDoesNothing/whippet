/**
 * Models shared by the data layer tests: teams, users (soft deletes, timestamps), posts (cascade), profiles
 * (one each) and tokens (a uuid key).
 */
import { t } from "elysia";
import { defineDatabase } from "../../src/db/index";
import { belongsTo, defineData, defineModel, hasMany, hasOne } from "../../src/data/index";
import { createTablesSql } from "../../src/data/schema";

export const teams = defineModel("teams", {
  columns: { id: t.Integer(), name: t.String() },
  relations: { members: hasMany("users", "teamId") },
});

export const users = defineModel("users", {
  columns: {
    id: t.Integer(),
    email: t.String({ format: "email" }),
    name: t.String(),
    bio: t.Nullable(t.String()),
    role: t.Optional(t.UnionEnum(["member", "admin"])),
    active: t.Optional(t.Boolean({ default: true })),
    settings: t.Optional(t.Object({ theme: t.String() }, { default: { theme: "light" } })),
    teamId: t.Nullable(t.Integer()),
  },
  timestamps: true,
  softDeletes: true,
  indexes: [{ columns: ["email"], unique: true }],
  relations: {
    posts: hasMany("posts", "userId"),
    profile: hasOne("profiles", "userId"),
    team: belongsTo("teams", "teamId", { onDelete: "set null" }),
  },
});

export const posts = defineModel("posts", {
  columns: { id: t.Integer(), userId: t.Integer(), title: t.String(), score: t.Optional(t.Number({ default: 0 })) },
  relations: { author: belongsTo("users", "userId", { onDelete: "cascade" }) },
});

export const profiles = defineModel("profiles", {
  columns: { id: t.Integer(), userId: t.Integer(), website: t.String() },
  relations: { user: belongsTo("users", "userId") },
});

export const tokens = defineModel("tokens", {
  columns: { id: t.String({ format: "uuid" }), label: t.String(), expiresAt: t.Date() },
  publish: false,
});

export const models = { teams, users, posts, profiles, tokens };

/** A fresh in-memory database with the tables created from the models. */
export function freshData() {
  const database = defineDatabase({ path: ":memory:", migrate: "manual" });
  for (const statement of createTablesSql(Object.values(models), "sqlite")) database.sqlite.run(statement);
  return defineData({ database, models });
}
