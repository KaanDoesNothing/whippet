/**
 * The tracker's authorization rules, one role at a time: owners manage, members work on issues, viewers read and
 * comment, and people outside a team can do nothing in it, whatever record they name.
 */
// First: the in-memory database and the project's config, before app/policies.ts imports app/db.ts.
import "./setup";
import "./project";
import { describe, expect, test } from "bun:test";
import type { AccountUser } from "whippet-lang/accounts";
import { commentsPolicy, issuesPolicy, projectsPolicy, roleIn, teamsPolicy } from "../app/policies";

function person(id: string, teams: Record<string, string>): AccountUser {
  return {
    id,
    email: `${id}@example.com`,
    name: id,
    passwordHash: null,
    emailVerifiedAt: 1,
    authVersion: 1,
    createdAt: 1,
    data: { teams },
  };
}

const owner = person("olga", { "1": "owner" });
const member = person("mo", { "1": "member", "2": "viewer" });
const viewer = person("vic", { "1": "viewer" });
const stranger = person("sam", { "2": "owner" });
const forged = person("eve", { "1": "admin" });

const team = { id: 1, slug: "demo" };
const project = { teamId: 1, key: "WEB" };
const issue = { teamId: 1, number: 7, authorId: "mo" };
const comment = (authorId: string) => ({ teamId: 1, issueId: 3, authorId });

/** Calls one rule of a policy, as `can` does after matching the subject. */
function allows(policy: { readonly rules: object }, action: string, user: AccountUser, subject: unknown): boolean {
  const rule: unknown = Reflect.get(policy.rules, action);
  if (typeof rule !== "function") return false;
  return Reflect.apply(rule, undefined, [user, subject]) === true;
}

describe("roles", () => {
  test("come from the account's data.teams, and unknown roles count as none", () => {
    expect(roleIn(member, 1)).toBe("member");
    expect(roleIn(member, 2)).toBe("viewer");
    expect(roleIn(member, 3)).toBeNull();
    expect(roleIn(forged, 1)).toBeNull();
    expect(roleIn(null, 1)).toBeNull();
    expect(roleIn(person("x", {}), 1)).toBeNull();
  });
});

describe("teams", () => {
  test("everyone in the team sees it; only owners manage it and create projects", () => {
    for (const user of [owner, member, viewer]) expect(allows(teamsPolicy, "view", user, team)).toBe(true);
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

  test("the blueprint's list is open, because its scope narrows rows to the user's teams", () => {
    expect(allows(issuesPolicy, "list", stranger, undefined)).toBe(true);
  });

  test("a record names its team; moving it to another team is checked against that team", () => {
    expect(allows(issuesPolicy, "update", member, { ...issue, teamId: 2 })).toBe(false);
    expect(allows(issuesPolicy, "update", stranger, { ...issue, teamId: 2 })).toBe(true);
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
    expect(allows(commentsPolicy, "delete", person("vic", {}), comment("vic"))).toBe(false);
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
