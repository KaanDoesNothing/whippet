// app/models.ts: each table described once, with the same `t` schemas routes and forms use
import { t } from "elysia";
import { belongsTo, defineModel, hasMany, type RowOf } from "whippet-lang/data";

export const teams = defineModel("teams", {
  columns: { id: t.Integer(), name: t.String({ maxLength: 100 }) },
  relations: { members: hasMany("users", "teamId") },
});

export const users = defineModel("users", {
  columns: {
    id: t.Integer(),
    email: t.String({ format: "email", maxLength: 254 }),
    name: t.String({ minLength: 1, maxLength: 100 }),
    bio: t.Nullable(t.String({ maxLength: 500 })),
    role: t.Optional(t.UnionEnum(["member", "admin"])),
    teamId: t.Nullable(t.Integer()),
  },
  timestamps: true,
  softDeletes: true,
  indexes: [{ columns: ["email"], unique: true }],
  relations: {
    posts: hasMany("posts", "userId"),
    team: belongsTo("teams", "teamId", { onDelete: "set null" }),
  },
});

export const posts = defineModel("posts", {
  columns: {
    id: t.Integer(),
    userId: t.Integer(),
    title: t.String({ minLength: 1, maxLength: 200 }),
    published: t.Optional(t.Boolean({ default: false })),
  },
  timestamps: true,
  relations: { author: belongsTo("users", "userId", { onDelete: "cascade" }) },
});

/** { id: number; email: string; ...; createdAt: Date; updatedAt: Date; deletedAt: Date | null } */
export type User = RowOf<typeof users>;
