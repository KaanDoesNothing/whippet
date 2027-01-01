/**
 * Who may do what. Every action in the tracker checks one of these with `authorize` (or `can` in templates), and the
 * issues blueprint checks `issues.<action>`. Roles live in the members table: each policy's `load` reads the
 * user's memberships, and the projects of those teams, once per request before anything checks (one query, shared
 * by the four policies), so the synchronous rules read the table's current state.
 *
 * - owner: everything in the team, including members, projects and other people's comments
 * - member: create, edit, close and assign issues, manage labels, comment
 * - viewer: read and comment
 *
 * Imported once by whippet.config.ts, so the rules exist before the first request.
 */
import { definePolicy, type AccountUser } from "whippet-lang/accounts";
import db from "./db";
import type { Role } from "./models";

/** What the rules know about the user: the role in each team, and the team of each project in those teams. */
export interface Access {
  readonly roles: ReadonlyMap<number, Role>;
  readonly projectTeams: ReadonlyMap<number, number>;
}

interface AccessRow {
  readonly teamId: number | string;
  readonly role: string;
  readonly projectId: number | string | null;
}

const isRole = (value: string): value is Role => value === "owner" || value === "member" || value === "viewer";

/**
 * The user's memberships and their teams' projects, in one query. Every policy shares this function, so it runs
 * once per request of a signed-in user.
 */
export async function loadAccess(user: Pick<AccountUser, "id">): Promise<Access> {
  const rows = await db.sql<AccessRow>`
    SELECT m."teamId" AS "teamId", m."role" AS "role", p."id" AS "projectId"
    FROM "members" m LEFT JOIN "projects" p ON p."teamId" = m."teamId"
    WHERE m."userId" = ${user.id}`;
  const roles = new Map<number, Role>();
  const projectTeams = new Map<number, number>();
  for (const row of rows) {
    if (!isRole(row.role)) continue;
    roles.set(Number(row.teamId), row.role);
    if (row.projectId !== null) projectTeams.set(Number(row.projectId), Number(row.teamId));
  }
  return { roles, projectTeams };
}

/** The role the user holds in the team, or `null`. */
export function roleIn(access: Access, teamId: number | undefined): Role | null {
  return teamId === undefined ? null : (access.roles.get(teamId) ?? null);
}

const writer = (access: Access, teamId: number | undefined): boolean => {
  const role = roleIn(access, teamId);
  return role === "owner" || role === "member";
};
const reader = (access: Access, teamId: number | undefined): boolean => roleIn(access, teamId) !== null;
const owner = (access: Access, teamId: number | undefined): boolean => roleIn(access, teamId) === "owner";
/** The team of a project, when it is one of the user's teams. */
const teamOf = (access: Access, projectId: number): number | undefined => access.projectTeams.get(projectId);

const has = (value: unknown, ...keys: string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && keys.every((key) => key in value);

/** A team, as rules see it. */
export interface TeamSubject {
  readonly id: number;
  readonly slug: string;
}

/** A project, as rules see it. */
export interface ProjectSubject {
  readonly teamId: number;
  readonly key: string;
}

/** An issue, as rules see it: a row of the issues table, or the values of a new one. */
export interface IssueSubject {
  readonly projectId: number;
  readonly number: number;
  readonly authorId: string;
}

/** A comment with the project of its issue. */
export interface CommentSubject {
  readonly projectId: number;
  readonly issueId: number;
  readonly authorId: string;
}

export const teamsPolicy = definePolicy<TeamSubject, Access>("teams", {
  matches: (value): value is TeamSubject => has(value, "id", "slug") && !has(value, "teamId"),
  load: loadAccess,
  view: (_user: AccountUser, team: TeamSubject, access: Access) => reader(access, team.id),
  createProject: (_user: AccountUser, team: TeamSubject, access: Access) => owner(access, team.id),
  manage: (_user: AccountUser, team: TeamSubject, access: Access) => owner(access, team.id),
});

export const projectsPolicy = definePolicy<ProjectSubject, Access>("projects", {
  matches: (value): value is ProjectSubject => has(value, "teamId", "key"),
  load: loadAccess,
  view: (_user: AccountUser, project: ProjectSubject, access: Access) => reader(access, project.teamId),
  createIssue: (_user: AccountUser, project: ProjectSubject, access: Access) => writer(access, project.teamId),
  manageLabels: (_user: AccountUser, project: ProjectSubject, access: Access) => writer(access, project.teamId),
  update: (_user: AccountUser, project: ProjectSubject, access: Access) => owner(access, project.teamId),
});

export const issuesPolicy = definePolicy<IssueSubject, Access>("issues", {
  matches: (value): value is IssueSubject => has(value, "projectId", "number", "authorId"),
  load: loadAccess,
  // The blueprint's list: its `scope` narrows the rows to the user's projects, and `show` checks each one.
  list: () => true,
  show: (_user: AccountUser, issue: IssueSubject, access: Access) => reader(access, teamOf(access, issue.projectId)),
  comment: (_user: AccountUser, issue: IssueSubject, access: Access) => reader(access, teamOf(access, issue.projectId)),
  update: (_user: AccountUser, issue: IssueSubject, access: Access) => writer(access, teamOf(access, issue.projectId)),
  delete: (_user: AccountUser, issue: IssueSubject, access: Access) => owner(access, teamOf(access, issue.projectId)),
});

export const commentsPolicy = definePolicy<CommentSubject, Access>("comments", {
  matches: (value): value is CommentSubject => has(value, "projectId", "issueId", "authorId"),
  load: loadAccess,
  // Authors edit and delete their own comments while they still belong to the team; owners delete any.
  update: (user: AccountUser, comment: CommentSubject, access: Access) =>
    comment.authorId === user.id && reader(access, teamOf(access, comment.projectId)),
  delete: (user: AccountUser, comment: CommentSubject, access: Access) => {
    const team = teamOf(access, comment.projectId);
    return (comment.authorId === user.id && reader(access, team)) || owner(access, team);
  },
});
