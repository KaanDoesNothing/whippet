// app/team-policies.ts: roles in a table, loaded once per request and read by every rule.
import { definePolicy, type AccountUser } from "whippet-lang/accounts";
import { defineData, defineModel } from "whippet-lang/data";
import { t } from "elysia";

const members = defineModel("members", {
  columns: { id: t.Integer(), teamId: t.Integer(), userId: t.String(), role: t.UnionEnum(["owner", "member"]) },
});
const db = defineData({ url: Bun.env.DATABASE_URL ?? "sqlite://app.sqlite", models: { members } });

export interface Project {
  readonly teamId: number;
  readonly key: string;
}

/** The user's role in each team. */
export type Roles = ReadonlyMap<number, "owner" | "member">;

// One query per request of a signed-in user, before the page, action or route runs. Policies that share
// this function share the call.
async function loadRoles(user: AccountUser): Promise<Roles> {
  const rows = await db.members.where({ userId: user.id }).all();
  return new Map(rows.map((row) => [row.teamId, row.role]));
}

export const projects = definePolicy<Project, Roles>("projects", {
  matches: (value): value is Project => typeof value === "object" && value !== null && "teamId" in value,
  load: loadRoles,
  // Rules stay synchronous: the roles are the third argument.
  view: (_user: AccountUser, project: Project, roles: Roles) => roles.has(project.teamId),
  update: (_user: AccountUser, project: Project, roles: Roles) => roles.get(project.teamId) === "owner",
});
