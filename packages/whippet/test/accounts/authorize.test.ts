/**
 * Gates and policies (decision 0565): `can` and `authorize` with a context, in templates without one, and with
 * API token scopes.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { authorize, can, defineGate, definePolicy, isForbidden, resetAuthorization } from "../../src/accounts/index";
import type { AccountUser } from "../../src/accounts/index";
import { accountsApp, browser } from "./helpers";

interface Post {
  readonly authorId: string;
  readonly title: string;
}

afterEach(() => {
  resetAuthorization();
});

describe("without a plugin", () => {
  test("guests and unknown contexts are refused", () => {
    defineGate("anything", () => true);
    expect(can({}, "anything")).toBe(false);
    expect(can("anything")).toBe(false);
    expect(() => {
      authorize({}, "anything");
    }).toThrow("Forbidden");
    try {
      authorize("anything");
    } catch (error) {
      expect(isForbidden(error)).toBe(true);
    }
  });

  test("bad names are refused at definition", () => {
    expect(() => defineGate("has space", () => true)).toThrow("defineGate(name)");
    expect(() => definePolicy("a.b", {})).toThrow("definePolicy(name)");
  });
});

describe("in an app", () => {
  test("gates, policies, before, scopes and templates", async () => {
    const posts = definePolicy<Post>("posts", {
      matches: (value): value is Post => typeof value === "object" && value !== null && "authorId" in value,
      before: (who) => (who.data.role === "admin" ? true : undefined),
      view: () => true,
      update: (who: AccountUser, post: Post) => post.authorId === who.id,
    });
    const editPost = defineGate("edit-post", (who, post: Post) => post.authorId === who.id);
    defineGate("see-secrets", (who) => who.name === "Ada");
    const mine: Post = { authorId: "1", title: "Mine" };
    const theirs: Post = { authorId: "2", title: "Theirs" };
    const results: Record<string, boolean> = {};
    const app = accountsApp({}, { pages: join(import.meta.dir, "fixture/pages") }).get("/check", ({ whippet: ctx }) => {
      results.gate = can(ctx, editPost, mine);
      results.gateOther = can(ctx, "edit-post", theirs);
      results.view = can(ctx, "view", theirs);
      results.update = can(ctx, "update", mine);
      results.updateOther = can(ctx, "posts.update", theirs);
      results.unknown = can(ctx, "launch", mine);
      results.policyName = posts.name === "posts";
      try {
        authorize(ctx, "update", theirs);
        results.authorized = true;
      } catch (error) {
        results.authorized = !isForbidden(error);
      }
      return "ok";
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", { name: "Ada", email: "ada@example.com", password: "correct horse battery" });
    expect(await visitor.text("/")).toContain("<p>The secret.</p>");
    await visitor.get("/check");
    expect(results).toEqual({
      gate: true,
      gateOther: false,
      view: true,
      update: true,
      updateOther: false,
      unknown: false,
      policyName: true,
      authorized: false,
    });
    expect(await browser(app).text("/")).not.toContain("The secret.");
  });

  test("a forbidden page answers 403", async () => {
    defineGate("never", () => false);
    const app = accountsApp().get("/admin", ({ whippet: ctx }) => {
      authorize(ctx, "never");
      return "admin";
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", { name: "Ada", email: "ada@example.com", password: "correct horse battery" });
    expect((await visitor.get("/admin")).status).toBe(403);
  });
});
