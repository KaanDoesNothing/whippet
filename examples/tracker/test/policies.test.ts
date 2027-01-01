/**
 * The tracker's authorization rules, one role at a time: owners manage, members work on issues, viewers read and
 * comment, and people outside a team can do nothing in it, whatever record they name. Roles come from the members
 * table through the policies' `load`.
 */
// First: the in-memory database and the project's config, before app/policies.ts imports app/db.ts.
import "./setup";
import "./project";
import { describe, expect, test } from "bun:test";
import type { AccountUser } from "whippet-lang/accounts";
import db from "../app/db";
import type { Role } from "../app/models";
import {
  commentsPolicy,
  issuesPolicy,
  loadAccess,
  projectsPolicy,
  roleIn,
  teamsPolicy,
  type Access,
} from "../app/policies";

function person(id: string): AccountUser {
  return {
    id,
    email: `${id}@example.com`,
    name: id,
    passwordHash: null,
    emailVerifiedAt: 1,
    authVersion: 1,
    createdAt: 1,
    data: {},
  };
}

/** What `load` answers for someone with these roles; project 10 is in team 1, project 20 in team 2. */
function access(roles: Record<number, Role>): Access {
  const teams = new Map(Object.entries(roles).map(([team, role]) => [Number(team), role]));
  const projects = new Map([...teams.keys()].map((team) => [team * 10, team]));
  return { roles: teams, projectTeams: projects };
}

const owner = { user: person("olga"), access: access({ 1: "owner" }) };
const member = { user: person("mo"), access: access({ 1: "member", 2: "viewer" }) };
const viewer = { user: person("vic"), access: access({ 1: "viewer" }) };
const stranger = { user: person("sam"), access: access({ 2: "owner" }) };
type Who = typeof owner;

const team = { id: 1, slug: "demo" };
const project = { teamId: 1, key: "WEB" };
const issue = { projectId: 10, number: 7, authorId: "mo" };
const comment = (authorId: string) => ({ projectId: 10, issueId: 3, authorId });

/** Calls one rule of a policy, as `can` does after matching the subject and loading. */
function allows(policy: { readonly rules: object }, action: string, who: Who, subject: unknown): boolean {
  const rule: unknown = Reflect.get(policy.rules, action);
  if (typeof rule !== "function") return false;
  return Reflect.apply(rule, undefined, [who.user, subject, who.access]) === true;
}

describe("roles", () => {
  test("are read from the members table, and a change shows on the next load", async () => {
    const created = await db.teams.insert({ name: "Load", slug: "load-test" });
    const other = await db.teams.insert({ name: "Other", slug: "load-other" });
    const web = await db.projects.insert({ teamId: created.id, key: "LOAD", name: "Load" });
    await db.people.insert({ id: "load-user", name: "L", email: "load@example.com" });
    await db.members.insertMany([
      { teamId: created.id, userId: "load-user", role: "member" },
      { teamId: other.id, userId: "load-user", role: "viewer" },
    ]);
    const before = await loadAccess({ id: "load-user" });
    expect(roleIn(before, created.id)).toBe("member");
    expect(roleIn(before, other.id)).toBe("viewer");
    expect(before.projectTeams.get(web.id)).toBe(created.id);
    expect(before.projectTeams.size).toBe(1); // the other team has no project
    await db.members.where({ teamId: created.id, userId: "load-user" }).update({ role: "owner" });
    expect(roleIn(await loadAccess({ id: "load-user" }), created.id)).toBe("owner");
    expect((await loadAccess({ id: "nobody" })).roles.size).toBe(0);
    expect(roleIn(before, undefined)).toBeNull();
  });

  test("the four policies share one load, so a request runs it once", () => {
    const loads = [teamsPolicy, projectsPolicy, issuesPolicy, commentsPolicy].map((policy) => policy.rules.load);
    expect(new Set(loads).size).toBe(1);
    expect(loads[0]).toBe(loadAccess);
  });
});

describe("teams", () => {
  test("everyone in the team sees it; only owners manage it and create projects", () => {
    for (const who of [owner, member, viewer]) expect(allows(teamsPolicy, "view", who, team)).toBe(true);
    expect(allows(teamsPolicy, "view", stranger, team)).toBe(false);
    expect(allows(teamsPolicy, "manage", owner, team)).toBe(true);
    expect(allows(teamsPolicy, "manage", member, team)).toBe(false);
    expect(allows(teamsPolicy, "createProject", owner, team)).toBe(true);
    expect(allows(teamsPolicy, "createProject", viewer, team)).toBe(false);
  });
});

describe("projects", () => {
  test("members and owners file issues and manage labels; viewers only look", () => {
    expect(allows(projectsPolicy, "view", viewer, project)).toBe(true);
    expect(allows(projectsPolicy, "createIssue", member, project)).toBe(true);
    expect(allows(projectsPolicy, "createIssue", viewer, project)).toBe(false);
    expect(allows(projectsPolicy, "manageLabels", owner, project)).toBe(true);
    expect(allows(projectsPolicy, "manageLabels", viewer, project)).toBe(false);
    expect(allows(projectsPolicy, "update", member, project)).toBe(false);
    expect(allows(projectsPolicy, "view", stranger, project)).toBe(false);
  });
});

describe("issues", () => {
  test("viewers read and comment, members edit, owners delete, strangers nothing", () => {
    expect(allows(issuesPolicy, "show", viewer, issue)).toBe(true);
    expect(allows(issuesPolicy, "comment", viewer, issue)).toBe(true);
    expect(allows(issuesPolicy, "update", viewer, issue)).toBe(false);
    expect(allows(issuesPolicy, "update", member, issue)).toBe(true);
    expect(allows(issuesPolicy, "delete", member, issue)).toBe(false);
    expect(allows(issuesPolicy, "delete", owner, issue)).toBe(true);
    for (const action of ["show", "comment", "update", "delete"]) {
      expect(allows(issuesPolicy, action, stranger, issue)).toBe(false);
    }
  });

  test("the blueprint's list is open, because its scope narrows rows to the user's projects", () => {
    expect(allows(issuesPolicy, "list", stranger, undefined)).toBe(true);
  });

  test("an issue's team is its project's: another team's project is checked against that team", () => {
    expect(allows(issuesPolicy, "update", member, { ...issue, projectId: 20 })).toBe(false);
    expect(allows(issuesPolicy, "update", stranger, { ...issue, projectId: 20 })).toBe(true);
    // A project in none of the user's teams belongs to no team the user is in.
    expect(allows(issuesPolicy, "show", owner, { ...issue, projectId: 99 })).toBe(false);
  });
});

describe("comments", () => {
  test("authors edit and delete their own while in the team; owners delete any", () => {
    expect(allows(commentsPolicy, "update", viewer, comment("vic"))).toBe(true);
    expect(allows(commentsPolicy, "update", viewer, comment("mo"))).toBe(false);
    expect(allows(commentsPolicy, "delete", viewer, comment("vic"))).toBe(true);
    expect(allows(commentsPolicy, "delete", member, comment("vic"))).toBe(false);
    expect(allows(commentsPolicy, "delete", owner, comment("vic"))).toBe(true);
    // Someone who left the team cannot touch what they wrote there.
    expect(allows(commentsPolicy, "delete", { user: person("vic"), access: access({}) }, comment("vic"))).toBe(false);
  });
});

describe("subjects", () => {
  test("each policy recognises its own records only", () => {
    expect(teamsPolicy.rules.matches?.(team)).toBe(true);
    expect(teamsPolicy.rules.matches?.(project)).toBe(false);
    expect(projectsPolicy.rules.matches?.(project)).toBe(true);
    expect(projectsPolicy.rules.matches?.(issue)).toBe(false);
    expect(issuesPolicy.rules.matches?.(issue)).toBe(true);
    expect(issuesPolicy.rules.matches?.(comment("x"))).toBe(false);
    expect(commentsPolicy.rules.matches?.(comment("x"))).toBe(true);
  });
});
