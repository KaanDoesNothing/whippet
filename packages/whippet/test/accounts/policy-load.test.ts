/**
 * Policies that load (decision 0895): `load` runs once per request of a signed-in user, before the page or route,
 * its result reaches every rule and `policyData`, templates keep calling `can()`, and sync policies load nothing.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  authorize,
  can,
  definePolicy,
  defineGate,
  isForbidden,
  loadPolicies,
  policyData,
  resetAuthorization,
  type AccountUser,
} from "../../src/accounts/index";
import { runLoaders } from "../../src/accounts/policy-data";
import { accountsApp, browser } from "./helpers";

interface TeamThing {
  readonly teamId: number;
}
type Roles = ReadonlyMap<number, "owner" | "viewer">;

const isTeamThing = (value: unknown): value is TeamThing =>
  typeof value === "object" && value !== null && "teamId" in value;

afterEach(() => {
  resetAuthorization();
});

const ADA = { name: "Ada", email: "ada@example.com", password: "correct horse battery" };

/** Roles "in a table": a map the test changes, read through an async load that counts its calls. */
function rolesTable() {
  const table = new Map<string, Map<number, "owner" | "viewer">>();
  const calls: string[] = [];
  const load = async (user: AccountUser): Promise<Roles> => {
    calls.push(user.id);
    await Bun.sleep(1);
    return new Map(table.get(user.id) ?? []);
  };
  return { table, calls, load };
}

describe("a policy with load", () => {
  test("runs once per request, shared by policies with the same load, and reaches rules and templates", async () => {
    const roles = rolesTable();
    const teams = definePolicy<TeamThing, Roles>("teams", {
      matches: isTeamThing,
      load: roles.load,
      before: (_user, action, loaded) => (action === "anything" && loaded.get(1) === "owner" ? true : undefined),
      view: (_user: AccountUser, team: TeamThing, loaded: Roles) => loaded.has(team.teamId),
      manage: (_user: AccountUser, team: TeamThing, loaded: Roles) => loaded.get(team.teamId) === "owner",
    });
    definePolicy<TeamThing, Roles>("projects", {
      load: roles.load,
      view: (_user: AccountUser, project: TeamThing, loaded: Roles) => loaded.has(project.teamId),
    });
    const seen: Record<string, unknown> = {};
    const app = accountsApp({}, { pages: join(import.meta.dir, "fixture/pages") }).get("/check", ({ whippet: ctx }) => {
      seen.view = can(ctx, "teams.view", { teamId: 1 });
      seen.manage = can(ctx, "manage", { teamId: 1 });
      seen.project = can(ctx, "projects.view", { teamId: 2 });
      seen.anything = can(ctx, "teams.anything", { teamId: 9 });
      seen.data = [...(policyData(ctx, teams)?.entries() ?? [])];
      return "ok";
    });
    const visitor = browser(app);
    await visitor.get("/check");
    expect(roles.calls).toEqual([]); // guests load nothing
    expect(seen.view).toBe(false);
    expect(seen.data).toEqual([]);
    await visitor.post("/auth/sign-up", ADA);
    const id = roles.calls[0] ?? "";
    expect(roles.calls).toHaveLength(1); // signed in during the request: loaded for the new user
    roles.calls.length = 0;

    roles.table.set(id, new Map([[1, "viewer"]]));
    await visitor.get("/check");
    expect(roles.calls).toEqual([id]); // one call for two policies and four checks
    expect(seen).toEqual({ view: true, manage: false, project: false, anything: false, data: [[1, "viewer"]] });
    expect(await visitor.text("/team")).toContain("Reads the team.");

    // A change in the table shows on the next request: nothing is copied onto the account.
    roles.table.set(
      id,
      new Map([
        [1, "owner"],
        [2, "viewer"],
      ]),
    );
    await visitor.get("/check");
    expect(seen).toMatchObject({ view: true, manage: true, project: true, anything: true });
    expect(await visitor.text("/team")).toContain("Manages the team.");
  });

  test("loadPolicies runs it again after a change in the same request", async () => {
    const roles = rolesTable();
    definePolicy<TeamThing, Roles>("teams", {
      load: roles.load,
      manage: (_user: AccountUser, team: TeamThing, loaded: Roles) => loaded.get(team.teamId) === "owner",
    });
    const seen: boolean[] = [];
    const app = accountsApp().get("/promote", async ({ whippet: ctx }) => {
      seen.push(can(ctx, "teams.manage", { teamId: 1 }));
      roles.table.set(roles.calls[0] ?? "", new Map([[1, "owner"]]));
      seen.push(can(ctx, "teams.manage", { teamId: 1 })); // still what the request started with
      await loadPolicies(ctx);
      seen.push(can(ctx, "teams.manage", { teamId: 1 }));
      await loadPolicies({}); // no user, nothing to load
      return "ok";
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", ADA);
    await visitor.get("/promote");
    expect(seen).toEqual([false, false, true]);
  });

  test("a load that fails fails the request", async () => {
    definePolicy("teams", {
      load: () => {
        throw new Error("database down");
      },
      view: () => true,
    });
    const app = accountsApp({}, { onError: () => undefined }).get("/", () => "home");
    const visitor = browser(app);
    expect((await visitor.get("/")).status).toBe(200); // a guest loads nothing
    const response = await visitor.post("/auth/sign-up", ADA);
    expect(response.status).toBe(500);
  });

  test("a policy defined after the request started says how to load it", async () => {
    const app = accountsApp().get("/late", ({ whippet: ctx }) => {
      definePolicy("late", { load: () => 1, view: () => true });
      try {
        can(ctx, "late.view");
        return "allowed";
      } catch (error) {
        return error instanceof Error ? error.message : "";
      }
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", ADA);
    expect(await visitor.text("/late")).toContain("await loadPolicies(ctx)");
  });

  test("a load that is not a function is refused at definition", () => {
    expect(() => definePolicy("bad", { load: 1 as unknown as () => undefined })).toThrow("load must be a function");
  });
});

describe("rules", () => {
  test("an async rule or gate throws instead of allowing, and only true allows", async () => {
    definePolicy("posts", {
      // A rule that answers a promise: TypeScript lets it through as a load-shaped function, JavaScript always.
      update: () => Promise.resolve(true),
      truthy: (() => "yes") as unknown as () => boolean,
    });
    defineGate("async-gate", (() => Promise.resolve(true)) as unknown as () => boolean);
    const seen: Record<string, string | boolean> = {};
    const app = accountsApp().get("/check", ({ whippet: ctx }) => {
      for (const ability of ["posts.update", "async-gate"]) {
        try {
          seen[ability] = can(ctx, ability);
        } catch (error) {
          seen[ability] = error instanceof TypeError ? error.message : "";
        }
      }
      seen.truthy = can(ctx, "posts.truthy");
      seen.load = can(ctx, "posts.load");
      return "ok";
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", ADA);
    await visitor.get("/check");
    expect(seen["posts.update"]).toContain('The "posts.update" rule returned a promise');
    expect(seen["async-gate"]).toContain('The "async-gate" gate returned a promise');
    expect(seen.truthy).toBe(false);
    expect(seen.load).toBe(false);
  });

  test("authorize answers its subject", async () => {
    definePolicy<TeamThing>("teams", { matches: isTeamThing, view: () => true, manage: () => false });
    const gate = defineGate("open", (_user, value: number) => value > 0);
    const seen: unknown[] = [];
    const app = accountsApp().get("/check", ({ whippet: ctx }) => {
      const team = authorize(ctx, "view", { teamId: 3 });
      seen.push(team.teamId, authorize(ctx, gate, 5), authorize(ctx, "open", 7));
      try {
        authorize(ctx, "teams.manage", team);
      } catch (error) {
        seen.push(isForbidden(error));
      }
      return "ok";
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", ADA);
    await visitor.get("/check");
    expect(seen).toEqual([3, 5, 7, true]);
  });
});

describe("sync policies", () => {
  test("load nothing, so a request awaits nothing for them", async () => {
    definePolicy("posts", { view: () => true });
    const user: AccountUser = {
      id: "1",
      email: ADA.email,
      name: "Ada",
      passwordHash: null,
      emailVerifiedAt: null,
      authVersion: 1,
      createdAt: 0,
      data: {},
    };
    expect(runLoaders({}, user)).toBeUndefined();
    definePolicy("teams", { load: () => 1 });
    const ctx = {};
    await runLoaders(ctx, user);
    expect(runLoaders(ctx, user)).toBeUndefined(); // already loaded for this user
  });
});
