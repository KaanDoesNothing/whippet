/**
 * `whippet-lang/test` (decisions 0442 and 0443) against a small project with a component, a live counter and a
 * page that needs a session.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  callAction,
  createCookieJar,
  createTestApp,
  queryHtml,
  renderComponent,
  signIn,
  signOut,
  testContext,
  TEST_SECRET,
} from "../../src/test";
import Counter from "./fixture/app/components/Counter.whip";
import Greeting from "./fixture/app/components/Greeting.whip";

const root = join(import.meta.dir, "fixture");

describe("queryHtml", () => {
  const view = queryHtml(
    '<main><ul><li>One</li><li class="on" data-x="a&amp;b">Two &amp; <b>three</b></li></ul><img class="on" alt="x"><p>a</p><p>b</p><script>var a</script></main>',
  );

  test("finds elements with attributes and text", () => {
    expect(view.find("li").map((li) => li.text)).toEqual(["One", "Two & three"]);
    expect(view.get("li.on").attributes).toEqual({ class: "on", "data-x": "a&b" });
    expect(view.find(".on").map((element) => element.tag)).toEqual(["li", "img"]);
    expect(view.has("img")).toBe(true);
    expect(view.has("table")).toBe(false);
    expect(view.attr("img", "alt")).toBe("x");
    expect(view.attr("table", "alt")).toBeNull();
    expect(view.text("ul")).toBe("OneTwo & three");
    expect(view.text()).toBe("One Two & three a b");
    expect(() => view.get("table")).toThrow('No element matches "table"');
  });
});

describe("renderComponent", () => {
  test("renders with props, escaping, defaults and children", async () => {
    const view = await renderComponent(Greeting, { name: "<Ada>", admin: true }, { children: "<em>hi</em>" });
    expect(view.text("p.greeting")).toBe("Hello, <Ada>! (admin)");
    expect(view.html).toContain("&lt;Ada&gt;");
    expect(view.get("em").text).toBe("hi");
  });

  test("renders a live component with a signed snapshot", async () => {
    const view = await renderComponent(Counter, { start: 3 }, { session: { userId: 1 } });
    expect(view.text("button")).toBe("Count 3");
    expect(view.attr("[data-whippet]", "data-whippet-component")).toEndWith("app/components/Counter");
  });

  test("renders as a page and gives a context with a session", async () => {
    const page = await renderComponent(Greeting, { name: "Ada" }, { page: true, slots: {} });
    expect(page.text()).toContain("Hello, Ada!");
    const ctx = testContext({ context: {}, secret: TEST_SECRET });
    expect(ctx.session.data).toBeNull();
    const signedIn = testContext({ session: { userId: 2 } });
    expect(signedIn.session.data).toEqual({ userId: 2 } as never);
    await expect(signedIn.session.set({})).rejects.toThrow("the session is fixed");
  });
});

describe("createTestApp", () => {
  test("applies the modules' plugins and app/server.ts, with or without overrides (decision 0914)", async () => {
    const extended = join(import.meta.dir, "extended");
    for (const config of [undefined, { navigation: false }]) {
      const app = await createTestApp({ root: extended, ...(config === undefined ? {} : { config }) });
      expect(await (await app.fetch("/from-module")).text()).toBe("module");
      expect(await (await app.fetch("/from-server-file")).text()).toBe("server file");
    }
  });

  test("gives a config whose secret was read empty the test secret (decision 0926)", async () => {
    const app = await createTestApp({ root: join(import.meta.dir, "unset-secret") });
    expect(app.config.secret).not.toBe("");
    expect((await app.page("/")).text("h1")).toBe("Signed");
    await signIn(app, { userId: 1 });
  });

  test("answers requests in memory and keeps the visitor's cookies", async () => {
    const app = await createTestApp({ root });
    const plain = await app.handle(new Request("http://localhost/"));
    expect(plain.status).toBe(200);
    const home = await app.page("/");
    expect(home.text("h1")).toBe("Home");
    expect(home.status).toBe(200);
    const admin = await app.fetch("/admin");
    expect(admin.status).toBe(303);
    expect(admin.headers.get("location")).toBe("/login");
    await expect(app.page("/admin")).rejects.toThrow("GET /admin answered 303");
  });

  test("signIn and signOut change the session for the next requests", async () => {
    const app = await createTestApp({ root });
    await signIn(app, { userId: 7 });
    expect(app.cookies.header()).not.toBe("");
    const admin = await app.page("/admin");
    expect(admin.text("p")).toBe('Signed in as {"userId":7}.');
    await signOut(app);
    expect(app.cookies.header()).toBe("");
    expect((await app.fetch("/admin")).status).toBe(303);
  });

  test("signIn explains when sessions are off", async () => {
    const app = await createTestApp({ root, config: { session: undefined } as never });
    await expect(signIn(app, { userId: 1 })).rejects.toThrow("signIn: the app answered 500");
  });
});

describe("callAction", () => {
  test("calls actions through the real endpoint and continues from the result", async () => {
    const app = await createTestApp({ root });
    const first = await callAction(app, "/", "add", [1]);
    expect(first.status).toBe(200);
    expect(first.state).toEqual({ count: 3 });
    expect(first.view?.text("button")).toBe("Count 3");
    expect(first.component).toEndWith("app/components/Counter");
    const second = await callAction(app, first, "add", [5]);
    expect(second.state).toEqual({ count: 8 });
    const reset = await callAction(app, { page: "/", component: "Counter" }, "reset");
    expect(reset.events).toEqual([{ name: "reset", detail: { at: 0 } }]);
  });

  test("reports refusals, failures and missing components", async () => {
    const app = await createTestApp({ root });
    const unknown = await callAction(app, "/", "nope");
    expect(unknown.status).toBe(400);
    expect(unknown.error).toContain("has no action");
    expect(unknown.snapshot).toBeNull();
    expect(unknown.state).toEqual({ count: 2 });
    const failed = await callAction(app, "/", "explode");
    expect(failed.status).toBe(500);
    expect(failed.error).toBe("boom");
    await expect(callAction(app, failed, "add", [1])).rejects.toThrow("returned no snapshot");
    await expect(callAction(app, "/login", "add")).rejects.toThrow("/login has no a live component");
    await expect(callAction(app, { page: "/", component: "Other" }, "add")).rejects.toThrow(
      'the live component "Other"',
    );
    await expect(callAction(app, "/admin", "add")).rejects.toThrow("GET /admin answered 303");
  });

  test("signs in first with `as`", async () => {
    const app = await createTestApp({ root });
    const result = await callAction(app, "/", "add", [1], { as: { userId: 3 }, bindings: {} });
    expect(result.status).toBe(200);
    expect(app.cookies.header()).not.toBe("");
  });
});

describe("cookie jar", () => {
  test("stores, expires and clears cookies", () => {
    const jar = createCookieJar();
    const response = new Response(null);
    response.headers.append("set-cookie", "a=1; Path=/; HttpOnly");
    response.headers.append("set-cookie", "b=2");
    response.headers.append("set-cookie", "broken");
    jar.store(response);
    expect(jar.header()).toBe("a=1; b=2");
    const expire = new Response(null);
    expire.headers.append("set-cookie", "a=; Max-Age=0");
    expire.headers.append("set-cookie", "b=2; Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    jar.store(expire);
    expect(jar.header()).toBe("");
    jar.set("c", "3");
    expect(jar.get("c")).toBe("3");
    jar.delete("c");
    expect(jar.get("c")).toBeNull();
    jar.set("d", "4");
    jar.clear();
    expect(jar.header()).toBe("");
  });
});
