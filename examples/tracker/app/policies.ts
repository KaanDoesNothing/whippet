/**
 * Who may do what. Every action in the tracker checks one of these with `authorize` (or `can` in templates), and the
 * issues blueprint checks `issues.<action>`. Rules are synchronous, so they read roles from the stored account's
 * `data.teams` (kept in step with the members table by app/teams.ts), and issues carry their `teamId`.
 *
 * - owner: everything in the team, including members, projects and other people's comments
 * - member: create, edit, close and assign issues, manage labels, comment
 * - viewer: read and comment
 *
 * Imported once by whippet.config.ts, so the rules exist before the first request.
 */
import { definePolicy, type AccountUser } from "whippet-lang/accounts";
import { rolesOf } from "./accounts";
import type { Role } from "./models";

/** The role the user holds in the team, or `null`. */
export function roleIn(user: AccountUser | null, teamId: number): Role | null {
  return rolesOf(user)[String(teamId)] ?? null;
}

const writer = (user: AccountUser, teamId: number): boolean => {
  const role = roleIn(user, teamId);
  return role === "owner" || role === "member";
};
const reader = (user: AccountUser, teamId: number): boolean => roleIn(user, teamId) !== null;
const owner = (user: AccountUser, teamId: number): boolean => roleIn(user, teamId) === "owner";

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
  readonly teamId: number;
  readonly number: number;
  readonly authorId: string;
}

/** A comment with the team of its issue. */
export interface CommentSubject {
  readonly teamId: number;
  readonly issueId: number;
  readonly authorId: string;
}

export const teamsPolicy = definePolicy<TeamSubject>("teams", {
  matches: (value): value is TeamSubject => has(value, "id", "slug") && !has(value, "teamId"),
  view: (user: AccountUser, team: TeamSubject) => reader(user, team.id),
  createProject: (user: AccountUser, team: TeamSubject) => owner(user, team.id),
  manage: (user: AccountUser, team: TeamSubject) => owner(user, team.id),
});

export const projectsPolicy = definePolicy<ProjectSubject>("projects", {
  matches: (value): value is ProjectSubject => has(value, "teamId", "key"),
  view: (user: AccountUser, project: ProjectSubject) => reader(user, project.teamId),
  createIssue: (user: AccountUser, project: ProjectSubject) => writer(user, project.teamId),
  manageLabels: (user: AccountUser, project: ProjectSubject) => writer(user, project.teamId),
  update: (user: AccountUser, project: ProjectSubject) => owner(user, project.teamId),
});

export const issuesPolicy = definePolicy<IssueSubject>("issues", {
  matches: (value): value is IssueSubject => has(value, "teamId", "number", "authorId"),
  // The blueprint's list: its `scope` narrows the rows to the user's teams, and `show` checks each one.
  list: () => true,
  show: (user: AccountUser, issue: IssueSubject) => reader(user, issue.teamId),
  comment: (user: AccountUser, issue: IssueSubject) => reader(user, issue.teamId),
  update: (user: AccountUser, issue: IssueSubject) => writer(user, issue.teamId),
  delete: (user: AccountUser, issue: IssueSubject) => owner(user, issue.teamId),
});

export const commentsPolicy = definePolicy<CommentSubject>("comments", {
  matches: (value): value is CommentSubject => has(value, "teamId", "issueId", "authorId"),
  // Authors edit and delete their own comments while they still belong to the team; owners delete any.
  update: (user: AccountUser, comment: CommentSubject) => comment.authorId === user.id && reader(user, comment.teamId),
  delete: (user: AccountUser, comment: CommentSubject) =>
    (comment.authorId === user.id && reader(user, comment.teamId)) || owner(user, comment.teamId),
});
