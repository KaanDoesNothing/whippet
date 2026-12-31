/**
 * `whippet make` (decisions 0580 to 0582): names, templates, conflicts, module generators, and every kind generated
 * into one project that `whippet check` accepts and whose generated test passes.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { main } from "../../src/cli";
import { BUILT_IN, checkFiles, fill } from "../../src/cli/generate/kinds";
import { checkName, routeOf, routeSegments, spell, type RouteSegment } from "../../src/cli/generate/names";
import { runMakeCommand } from "../../src/cli/generate/run";

// Inside the package: generated code imports `whippet-lang/...` by the package's own name, and the .whip loader
// compiles only files under the repository.
const scratch = mkdtempSync(join(import.meta.dir, ".tmp-make-"));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

const PACKAGE = join(import.meta.dir, "..", "..");
const exportsOf = (
  JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as { exports: Record<string, string> }
).exports;

function io(cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: { cwd, stdout: (text: string) => void out.push(text), stderr: (text: string) => void err.push(text) },
  };
}

let count = 0;
function project(): string {
  count += 1;
  const root = join(scratch, `p${String(count)}`);
  mkdirSync(join(root, "app", "pages"), { recursive: true });
  return root;
}

describe("names", () => {
  test("spell gives every form", () => {
    expect(spell("blog-post")).toEqual({
      kebab: "blog-post",
      pascal: "BlogPost",
      camel: "blogPost",
      title: "Blog post",
      plural: "blogPosts",
      table: "blog_posts",
    });
    expect(spell("UserCard").kebab).toBe("user-card");
    expect(spell("HTMLParser").kebab).toBe("html-parser");
    expect(spell("category").table).toBe("categories");
    expect(spell("box").plural).toBe("boxes");
    expect(spell("day").table).toBe("days");
  });

  test("checkName refuses paths and odd characters", () => {
    expect(checkName("welcome email")).toBeNull();
    expect(checkName("../x")).toContain("must start with a letter");
    expect(checkName("1st")).not.toBeNull();
    expect(checkName("a".repeat(65))).not.toBeNull();
  });

  test("routeSegments and routeOf", () => {
    const blog = routeSegments("/blog/[slug]/") as RouteSegment[];
    expect(routeOf(blog)).toEqual({ file: "blog/[slug]", url: "/blog/:slug" });
    expect(routeOf(routeSegments("docs/[...path]") as RouteSegment[])).toEqual({
      file: "docs/[...path]",
      url: "/docs/*",
    });
    expect(routeOf(routeSegments("") as RouteSegment[])).toEqual({ file: "index", url: "/" });
    expect(routeOf(routeSegments("users/index") as RouteSegment[])).toEqual({ file: "users/index", url: "/users" });
    expect(routeSegments("Blog")).toContain("lower-case");
    expect(routeSegments("a/../b")).toContain("lower-case");
    expect(routeSegments("[...a]/b")).toContain("must come last");
  });
});

describe("templates", () => {
  test("fill repeats __param__ lines and refuses leftovers", () => {
    expect(fill("a: __param__,\nb __name__", { name: "x" }, ["id", "slug"])).toBe("a: id,\na: slug,\nb x");
    expect(() => fill("__nope__", {})).toThrow("still holds __nope__");
  });

  test("checkFiles keeps generators inside the project", () => {
    expect(checkFiles("x", [{ path: "app/x.ts", contents: "" }])).toBeNull();
    for (const path of ["", "/etc/x", "C:/x", "a\\b", "a/../../b"]) {
      expect(checkFiles("x", [{ path, contents: "" }])).toContain('the generator "x"');
    }
  });

  test("every built-in kind has a description and an entry point that exists", () => {
    for (const generator of BUILT_IN) {
      expect(generator.description).not.toBe("");
      expect(exportsOf[`./${generator.requires ?? "app"}`]).toBeDefined();
    }
  });
});

describe("runMakeCommand", () => {
  test("help, unknown kinds, missing and bad names", async () => {
    const root = project();
    const help = io(root);
    expect(await runMakeCommand(undefined, [], help.io)).toBe(2);
    expect(help.out.join("\n")).toContain("migration [name]");
    expect(await runMakeCommand("list", [], io(root).io)).toBe(0);
    expect(await runMakeCommand("page", ["--help"], io(root).io)).toBe(0);
    const unknown = io(root);
    expect(await runMakeCommand("widget", ["x"], unknown.io)).toBe(2);
    expect(unknown.err.join("")).toContain('unknown kind "widget"');
    const missing = io(root);
    expect(await runMakeCommand("page", [], missing.io)).toBe(2);
    expect(missing.err.join("")).toContain("name what to make: whippet make page <path>");
    const bad = io(root);
    expect(await runMakeCommand("component", ["Forms/x"], bad.io)).toBe(2);
    expect(bad.err.join("")).toContain("folders must be lower-case");
    expect(await runMakeCommand("component", ["forms/1x"], io(root).io)).toBe(2);
    expect(await runMakeCommand("job", ["../evil"], io(root).io)).toBe(2);
    expect(await runMakeCommand("page", ["a", "b"], io(root).io)).toBe(2);
    expect(await runMakeCommand("page", ["a", "-x"], io(root).io)).toBe(2);
    expect(await runMakeCommand("page", ["a", "--root"], io(root).io)).toBe(2);
    expect(await runMakeCommand("page", ["a", "--root", "missing-folder"], io(root).io)).toBe(2);
    expect(await runMakeCommand("api", ["Bad"], io(root).io)).toBe(2);
    expect(await runMakeCommand("layout", ["Bad"], io(root).io)).toBe(2);
    const listener = io(root);
    expect(await runMakeCommand("listener", ["send-welcome"], listener.io)).toBe(2);
    expect(listener.err.join("")).toContain("--event <name>");
    expect(await runMakeCommand("listener", ["send-welcome", "--event", "9"], io(root).io)).toBe(2);
    expect(existsSync(join(root, "app", "listeners"))).toBe(false);
  });

  test("never replaces a file without --force, and says what it created", async () => {
    const root = project();
    const first = io(root);
    expect(await runMakeCommand(undefined, ["page", "about"], first.io)).toBe(0);
    expect(first.out).toEqual(["whippet make: created app/pages/about.whip"]);
    writeFileSync(join(root, "app", "pages", "about.whip"), "p Mine\n");
    const again = io(root);
    expect(await runMakeCommand("page", ["about"], again.io)).toBe(1);
    expect(again.err.join("")).toContain("app/pages/about.whip already exists. Nothing was written; pass --force");
    expect(readFileSync(join(root, "app", "pages", "about.whip"), "utf8")).toBe("p Mine\n");
    const forced = io(root);
    expect(await runMakeCommand("page", ["about", "--force"], forced.io)).toBe(0);
    expect(forced.out).toEqual(["whippet make: created app/pages/about.whip (replaced)"]);
    // Shared setup files are written once and never count as conflicts.
    expect(await runMakeCommand("test", ["one"], io(root).io)).toBe(0);
    writeFileSync(join(root, "bunfig.toml"), "# mine\n");
    const second = io(root);
    expect(await runMakeCommand("test", ["two"], second.io)).toBe(0);
    expect(second.out).toEqual(["whippet make: created test/two.test.ts"]);
    expect(readFileSync(join(root, "bunfig.toml"), "utf8")).toBe("# mine\n");
  });

  test("hints at the next step", async () => {
    const root = project();
    const factory = io(root);
    expect(await runMakeCommand("factory", ["post"], factory.io)).toBe(0);
    expect(factory.out.at(-1)).toContain("run whippet make model post");
    const listener = io(root);
    expect(await runMakeCommand("listener", ["log-it", "--event", "post-saved"], listener.io)).toBe(0);
    expect(listener.out.at(-1)).toContain("run whippet make event post-saved");
    expect(await runMakeCommand("event", ["post-saved"], io(root).io)).toBe(0);
    const quiet = io(root);
    expect(await runMakeCommand("listener", ["log-again", "--event", "post-saved"], quiet.io)).toBe(0);
    expect(quiet.out).toEqual(["whippet make: created app/listeners/log-again.ts"]);
    const module = io(root);
    expect(await runMakeCommand("module", ["analytics"], module.io)).toBe(0);
    expect(module.out.at(-1)).toContain('modules: ["./modules/analytics.ts"]');
  });

  test("modules add kinds through the make:generators hook; a broken config leaves them out", async () => {
    const root = project();
    writeFileSync(
      join(root, "whippet.config.ts"),
      `import { defineConfig } from "whippet-lang/config";
import { defineModule } from "whippet-lang/modules";

const reports = defineModule({
  meta: { name: "reports" },
  setup(_options, whippet) {
    whippet.hook("make:generators", ({ generators }) => {
      generators.push({
        kind: "report",
        description: "A weekly report",
        files: ({ name }) => (name === "bad" ? [{ path: "../out.ts", contents: "" }] : [{ path: \`app/reports/\${name}.ts\`, contents: "export {};\\n" }]),
        next: () => "Schedule it.",
      });
    });
  },
});

export default defineConfig({ secret: "x".repeat(32), modules: [reports] });
`,
    );
    const made = io(root);
    expect(await runMakeCommand("report", ["weekly"], made.io)).toBe(0);
    expect(made.out).toEqual(["whippet make: created app/reports/weekly.ts", "whippet make: Schedule it."]);
    const outside = io(root);
    expect(await runMakeCommand("report", ["bad"], outside.io)).toBe(2);
    expect(outside.err.join("")).toContain("must be relative to the project");
    const broken = project();
    writeFileSync(join(broken, "whippet.config.ts"), "export default 1;\n");
    const warned = io(broken);
    expect(await runMakeCommand("page", ["x"], warned.io)).toBe(0);
    expect(warned.err.join("")).toContain("generators of modules are left out");
  });

  test("make migration hands over to make:migration", async () => {
    const root = project();
    const out = io(root);
    const code = await main(["make", "migration", "add bio"], out.io);
    expect(code).toBe(2);
    expect(out.err.join("")).toContain("whippet make:migration");
  });
});

describe("every kind in one project", () => {
  const root = join(scratch, "app");
  const minimal = join(PACKAGE, "..", "create-whippet", "templates", "minimal");

  const sh = async (cwd: string, ...command: string[]) => {
    const child = Bun.spawn([process.execPath, ...command], {
      cwd,
      env: { ...process.env, NO_COLOR: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, text: out + err };
  };

  test("generates every kind, passes whippet check, and the generated test passes", async () => {
    mkdirSync(join(root, "app", "pages"), { recursive: true });
    for (const file of ["tsconfig.json", "app/pages/_layout.whip"]) {
      writeFileSync(join(root, file), readFileSync(join(minimal, file), "utf8").replaceAll("%APP_NAME%", "Generated"));
    }
    writeFileSync(
      join(root, "whippet.config.ts"),
      'import { defineConfig } from "whippet-lang/config";\n\nexport default defineConfig({ secret: "generated-app-secret-".padEnd(48, "x") });\n',
    );
    writeFileSync(join(root, "app", "pages", "index.whip"), "h1 Home\n");
    const runs: [string, ...string[]][] = [
      ["page", "about"],
      ["page", "blog/[slug]"],
      ["layout", "admin"],
      ["component", "forms/user-card"],
      ["live", "click-counter"],
      ["api", "users/[id]"],
      ["api", "health"],
      ["middleware", "request-log"],
      ["model", "post"],
      ["factory", "post"],
      ["seeder", "post"],
      ["job", "welcome-email"],
      ["event", "user-registered"],
      ["listener", "send-welcome", "--event", "user-registered"],
      ["notification", "comment-posted"],
      ["email", "welcome"],
      ["policy", "post"],
      ["task", "cleanup"],
      ["module", "analytics"],
      ["test", "home"],
    ];
    const skipped: string[] = [];
    for (const [kind, ...rest] of runs) {
      const requires = BUILT_IN.find((generator) => generator.kind === kind)?.requires ?? "app";
      // A kind whose entry point has not landed yet is skipped, with the reason in the output (decision 0588).
      if (exportsOf[`./${requires}`] === undefined) {
        skipped.push(`${kind}: whippet-lang/${requires} is not exported yet`);
        continue;
      }
      const run = io(root);
      expect([kind, await runMakeCommand(kind, rest, run.io), run.err.join("")]).toEqual([kind, 0, ""]);
    }
    if (skipped.length > 0) console.warn(`whippet make: skipped ${skipped.join("; ")}`);
    const layout = io(root);
    expect(await runMakeCommand("layout", ["root"], layout.io)).toBe(1);
    expect(readFileSync(join(root, "app/pages/blog/[slug].whip"), "utf8")).toContain("params.slug");
    expect(readFileSync(join(root, "app/api/users/[id].ts"), "utf8")).toContain("GET /api/users/:id");
    expect(existsSync(join(root, "app/components/forms/UserCard.whip"))).toBe(true);
    expect(existsSync(join(root, "app/emails/Welcome.whip"))).toBe(true);

    const check = await sh(root, join(PACKAGE, "src", "cli.ts"), "check");
    expect(check.text).toContain("no problems");
    expect(check.code).toBe(0);
    // Here whippet-lang is this repository rather than node_modules, so the loader's root must hold both.
    const repository = join(PACKAGE, "..", "..").replaceAll("\\", "/");
    writeFileSync(
      join(root, "test", "preload.ts"),
      readFileSync(join(root, "test", "preload.ts"), "utf8").replace(
        "whippetPlugin()",
        `whippetPlugin({ root: "${repository}" })`,
      ),
    );
    // The generated routes answer, next to the generated test.
    writeFileSync(
      join(root, "test", "routes.test.ts"),
      `import { expect, test } from "bun:test";
import { join } from "node:path";
import { createTestApp } from "whippet-lang/test";

test("generated routes", async () => {
  const app = await createTestApp({ root: join(import.meta.dir, "..") });
  expect(await (await app.fetch("/about")).text()).toContain("This is /about.");
  expect(await (await app.fetch("/blog/hello")).text()).toContain("hello");
  expect(await (await app.fetch("/api/health")).json()).toEqual({ ok: true, route: "/api/health" });
  expect(await (await app.fetch("/api/users/7")).json()).toEqual({ ok: true, params: { id: "7" } });
});
`,
    );
    const tested = await sh(root, "test", "test/home.test.ts", "test/routes.test.ts");
    expect(tested.text).toContain("2 pass");
    expect(tested.code).toBe(0);
  }, 120_000);
});
