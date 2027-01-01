import { afterEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { WhippetCompileError } from "../../src/bun";
import {
  childArgs,
  childMain,
  compileErrors,
  describeError,
  runChild,
  type ChildMessage,
} from "../../src/cli/dev-child";
import type { Framework } from "../../src/cli/framework";
import type { Diagnostic } from "../../src/compiler/index";
import { removeProject, tempProject } from "./helpers";

const roots: string[] = [];
const project = (files: Record<string, string>): string => {
  const root = tempProject(files);
  roots.push(root);
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

const at = (line: number, column: number) => ({ line, column, offset: 0 });
const diagnostic: Diagnostic = {
  code: "WHIP2004",
  severity: "error",
  message: "`class=` needs a value.",
  span: { start: at(1, 3), end: at(1, 9) },
};
const compileError = (filename: string) => new WhippetCompileError(filename, "p(class=)", [diagnostic]);

describe("compileErrors", () => {
  test("imports every template and reports each broken file once", async () => {
    const root = project({
      "app/a.whip": "",
      "app/b.whip": "",
      "app/c.whip": "",
      "app/node_modules/d.whip": "",
      // Outside app/: a fixture or docs sample, not part of the app (decision 0280).
      "samples/broken.whip": "",
    });
    const loaded: string[] = [];
    const problems = await compileErrors(root, (url) => {
      loaded.push(url);
      // a and b both fail on b (a imports it); c fails for another reason, left to the app.
      if (url.endsWith("a.whip") || url.endsWith("b.whip")) return Promise.reject(compileError("b.whip"));
      return Promise.reject(new Error("missing import"));
    });
    expect(loaded).toEqual(["a", "b", "c"].map((name) => pathToFileURL(join(root, "app", `${name}.whip`)).href));
    expect(problems).toHaveLength(1);
    expect(problems[0]!.title).toBe("b.whip");
    expect(problems[0]!.text).toContain("error WHIP2004");
    expect(problems[0]!.text).toContain(" 1 | p(class=)");
  });
});

describe("describeError", () => {
  test("uses the code frames of a compile error", () => {
    expect(describeError(compileError("x.whip")).title).toBe("x.whip");
  });

  test("uses the stack of other errors", () => {
    const problem = describeError(new TypeError("bad"));
    expect(problem.title).toBe("TypeError: bad");
    expect(problem.text).toContain("bad");
    const bare = new Error("no stack");
    Object.defineProperty(bare, "stack", { value: undefined });
    expect(describeError(bare).text).toBe("no stack");
  });

  test("shows only the message of Whippet's own startup checks", () => {
    expect(describeError(new Error("whippet: secret is empty."))).toEqual({
      title: "The app could not start",
      text: "whippet: secret is empty.",
    });
  });

  test("turns anything else into text", () => {
    expect(describeError("thrown string")).toEqual({ title: "The server could not start", text: "thrown string" });
  });
});

describe("childArgs", () => {
  test("reads --root and --framework", () => {
    expect(childArgs(["--root", "/p", "--framework", "/f.ts"])).toEqual({ root: "/p", framework: "/f.ts" });
    expect(childArgs([])).toEqual({ root: process.cwd(), framework: undefined });
  });
});

describe("runChild", () => {
  const framework = (fail = false): Framework<null> => ({
    loadConfig: () => Promise.resolve(null),
    createApp: () => (fail ? Promise.reject(new Error("no app")) : Promise.resolve(new Elysia().get("/", () => "hi"))),
  });

  test("starts the app on a free port and reports it", async () => {
    const root = project({ "app/a.whip": "" });
    const messages: ChildMessage[] = [];
    const stop = await runChild(
      { root, framework: framework() },
      (m) => messages.push(m),
      () => Promise.resolve(),
    );
    try {
      const message = messages[0];
      expect(message?.type).toBe("ready");
      if (message?.type !== "ready") return;
      expect(await (await fetch(`http://127.0.0.1:${String(message.port)}/`)).text()).toBe("hi");
    } finally {
      stop?.();
    }
  });

  test("reports compile errors without starting", async () => {
    const root = project({ "app/a.whip": "" });
    const messages: ChildMessage[] = [];
    const stop = await runChild(
      { root, framework: framework() },
      (m) => messages.push(m),
      () => Promise.reject(compileError("a.whip")),
    );
    expect(stop).toBeNull();
    expect(messages).toEqual([{ type: "error", problems: [describeError(compileError("a.whip"))] }]);
  });

  test("reports an app that cannot be created", async () => {
    const root = project({});
    const messages: ChildMessage[] = [];
    expect(await runChild({ root, framework: framework(true) }, (m) => messages.push(m))).toBeNull();
    expect(messages[0]).toMatchObject({ type: "error", problems: [{ title: "Error: no app" }] });
  });
});

describe("childMain", () => {
  test("starts the project with the framework core", async () => {
    const root = project({
      "whippet.config.ts": `export default { secret: "${"s".repeat(32)}" };\n`,
      "app/server.ts": 'export default (app) => app.get("/", () => "core");\n',
    });
    const messages: ChildMessage[] = [];
    const stop = await childMain(["--root", root], (m) => messages.push(m));
    try {
      const message = messages[0];
      if (message?.type !== "ready") throw new Error(JSON.stringify(message));
      expect(await (await fetch(`http://127.0.0.1:${String(message.port)}/`)).text()).toBe("core");
    } finally {
      stop?.();
    }
  });

  test("reports a --framework module that cannot be used", async () => {
    const root = project({ "framework.ts": "export const nothing = 1;\n" });
    const messages: ChildMessage[] = [];
    expect(
      await childMain(["--root", root, "--framework", join(root, "framework.ts")], (m) => messages.push(m)),
    ).toBeNull();
    const message = messages[0];
    expect(message?.type === "error" ? message.problems[0]?.title : "").toContain("TypeError");
  });
});
