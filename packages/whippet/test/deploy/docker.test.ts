/**
 * `whippet init docker` (decision 0305). Docker is not needed: the Dockerfile is parsed and checked by a small
 * linter here, and the commands of its final stage are run locally on a build copied to a folder of its own, the
 * way the image holds only `dist/`.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBuild } from "../../src/cli/build";
import { runInitCommand } from "../../src/cli/commands";
import { DOCKERIGNORE, dockerfile, runInitDocker } from "../../src/cli/docker";
import { removeProject, tempProject } from "../cli/helpers";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

interface Instruction {
  readonly keyword: string;
  readonly args: string;
  readonly line: number;
}

const KEYWORDS = new Set([
  "FROM",
  "ARG",
  "WORKDIR",
  "COPY",
  "RUN",
  "ENV",
  "USER",
  "EXPOSE",
  "HEALTHCHECK",
  "CMD",
  "ENTRYPOINT",
  "LABEL",
]);

/** Splits a Dockerfile into instructions: comments dropped, `\` continuations joined. */
function parse(text: string): Instruction[] {
  const instructions: Instruction[] = [];
  let pending = "";
  let start = 0;
  text.split("\n").forEach((raw, index) => {
    const line = raw.trimEnd();
    if (pending === "" && (line.trim() === "" || line.trimStart().startsWith("#"))) return;
    if (pending === "") start = index + 1;
    pending += line.endsWith("\\") ? `${line.slice(0, -1).trim()} ` : line.trim();
    if (line.endsWith("\\")) return;
    const space = pending.indexOf(" ");
    instructions.push({ keyword: pending.slice(0, space), args: pending.slice(space + 1), line: start });
    pending = "";
  });
  expect(pending).toBe("");
  return instructions;
}

/** The exec form of `CMD` and `HEALTHCHECK ... CMD`: a JSON array of strings. */
function execForm(args: string): string[] {
  const json = args.slice(args.indexOf("["));
  const value: unknown = JSON.parse(json);
  expect(Array.isArray(value) && value.every((part) => typeof part === "string")).toBe(true);
  // Checked just above to be an array of strings.
  return value as string[];
}

describe("the Dockerfile", () => {
  const text = dockerfile("1.5.0");
  const instructions = parse(text);
  const stages = instructions.filter((i) => i.keyword === "FROM");
  const finalStage = instructions.slice(instructions.lastIndexOf(stages.at(-1) ?? instructions[0]!));

  test("uses only known instructions, in upper case, with the BuildKit syntax line first", () => {
    expect(text.startsWith("# syntax=docker/dockerfile:1\n")).toBe(true);
    for (const instruction of instructions) expect(KEYWORDS.has(instruction.keyword)).toBe(true);
  });

  test("pins oven/bun to an exact version in both stages", () => {
    expect(instructions[0]).toMatchObject({ keyword: "ARG", args: "BUN_VERSION=1.5.0" });
    expect(stages.map((s) => s.args)).toEqual([
      "oven/bun:${BUN_VERSION} AS build",
      "oven/bun:${BUN_VERSION}-slim AS run",
    ]);
    expect(text).not.toContain(":latest");
  });

  test("keeps only dist/ in the final image and runs it as the non-root bun user", () => {
    const copies = finalStage.filter((i) => i.keyword === "COPY");
    expect(copies.map((c) => c.args)).toEqual(["--from=build --chown=bun:bun /app/dist ./dist"]);
    const user = finalStage.findIndex((i) => i.keyword === "USER");
    const cmd = finalStage.findIndex((i) => i.keyword === "CMD");
    expect(finalStage[user]?.args).toBe("bun");
    expect(user).toBeLessThan(cmd);
    expect(execForm(finalStage[cmd]?.args ?? "")).toEqual(["bun", "dist/server.js"]);
  });

  test("has a health check in exec form against /_whippet/health", () => {
    const check = finalStage.find((i) => i.keyword === "HEALTHCHECK");
    expect(check?.args).toMatch(/^--interval=\d+s --timeout=\d+s --start-period=\d+s --retries=\d+ CMD \[/);
    expect(execForm(check?.args ?? "").join(" ")).toContain("/_whippet/health");
  });

  test("never stores WHIPPET_SECRET in a layer", () => {
    for (const instruction of instructions.filter((i) => i.keyword === "ENV" || i.keyword === "ARG")) {
      expect(instruction.args).not.toContain("WHIPPET_SECRET");
    }
    const build = instructions.find((i) => i.keyword === "RUN" && i.args.includes("whippet build"));
    expect(build?.args).toStartWith("--mount=type=secret,id=WHIPPET_SECRET,env=WHIPPET_SECRET,required=false ");
  });

  test(".dockerignore keeps dependencies, output and secrets out of the context", () => {
    for (const entry of ["node_modules", "dist", ".whippet", ".env", ".env.*", ".git"]) {
      expect(DOCKERIGNORE.split("\n")).toContain(entry);
    }
  });
});

describe("whippet init docker", () => {
  test("writes both files, pins the running Bun, and says what the project still needs", async () => {
    const root = tempProject({ "whippet.config.ts": "export default { secret: '' };\n" });
    roots.push(root);
    const out: string[] = [];
    const code = await runInitCommand(["docker", "--root", root], {
      cwd: root,
      stdout: (t) => out.push(t),
      stderr: (t) => out.push(t),
    });
    expect(code).toBe(0);
    expect(readFileSync(join(root, "Dockerfile"), "utf8")).toContain(`ARG BUN_VERSION=${Bun.version}`);
    expect(readFileSync(join(root, ".dockerignore"), "utf8")).toBe(DOCKERIGNORE);
    expect(out.join("\n")).toContain("Run `bun install` first");
    expect(out.join("\n")).toContain("Add `health: true`");
  });

  test("says when whippet-lang comes from outside the project, and passes the secret to a prerendering build", async () => {
    const root = tempProject({
      "whippet.config.ts": "export default { secret: '', health: true, prerender: { crawl: true } };\n",
      "package.json": JSON.stringify({ dependencies: { "whippet-lang": "file:../whippet/packages/whippet" } }),
      "bun.lock": "{}\n",
    });
    roots.push(root);
    const out: string[] = [];
    expect(await runInitDocker({ root, force: false, log: (t) => out.push(t), error: (t) => out.push(t) })).toBe(0);
    const text = out.join("\n");
    expect(text).toContain("whippet-lang comes from ../whippet/packages/whippet, outside the project");
    expect(text).toContain("docker build --secret id=WHIPPET_SECRET,env=WHIPPET_SECRET -t my-site .");

    // A tarball packed into the project is inside it, and the registry version needs nothing.
    for (const spec of ["./vendor/whippet-lang-0.0.0.tgz", "0.0.0"]) {
      writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { "whippet-lang": spec } }));
      const lines: string[] = [];
      await runInitDocker({ root, force: true, log: (t) => lines.push(t), error: (t) => lines.push(t) });
      expect(lines.join("\n")).not.toContain("outside the project");
    }
  });

  test("does not replace existing files without --force", async () => {
    const root = tempProject({ Dockerfile: "FROM scratch\n", "bun.lock": "{}\n" });
    roots.push(root);
    const errors: string[] = [];
    const io = { root, log: () => undefined, error: (t: string) => errors.push(t) };
    expect(await runInitDocker({ ...io, force: false })).toBe(1);
    expect(errors[0]).toContain("Dockerfile already exist");
    expect(readFileSync(join(root, "Dockerfile"), "utf8")).toBe("FROM scratch\n");
    expect(await runInitDocker({ ...io, force: true, bunVersion: "1.5.0" })).toBe(0);
    expect(readFileSync(join(root, "Dockerfile"), "utf8")).toBe(dockerfile("1.5.0"));
  });

  test("refuses an unknown target", async () => {
    const errors: string[] = [];
    const io = { cwd: process.cwd(), stdout: () => undefined, stderr: (t: string) => errors.push(t) };
    expect(await runInitCommand(["kubernetes"], io)).toBe(2);
    expect(errors[0]).toContain("Unknown init target kubernetes.");
  });
});

describe("the final stage's commands, run locally", () => {
  test("dist/ alone serves the site, and the HEALTHCHECK command passes", async () => {
    const root = tempProject({
      "whippet.config.ts": `export default { secret: process.env.WHIPPET_SECRET ?? "", health: true };\n`,
      "app/pages/index.whip": "p Home\n",
      "public/robots.txt": "User-agent: *\n",
    });
    roots.push(root);
    expect(await runBuild({ root, log: () => undefined, error: () => undefined })).toBe(0);
    // `COPY --from=build /app/dist ./dist`: a folder holding only the build, outside the repository.
    const image = mkdtempSync(join(tmpdir(), "whippet-image-"));
    roots.push(image);
    cpSync(join(root, "dist"), join(image, "dist"), { recursive: true });
    expect(existsSync(join(image, "node_modules"))).toBe(false);
    const instructions = parse(dockerfile(Bun.version));
    const env = Object.fromEntries(
      (instructions.find((i) => i.keyword === "ENV")?.args ?? "").split(/\s+/).map((pair) => pair.split("=")),
    ) as Record<string, string>;
    expect(env).toEqual({ NODE_ENV: "production", HOST: "0.0.0.0", PORT: "3000" });
    // A free port instead of 3000; the health check reads PORT like the server.
    const free = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
    const port = String(free.port);
    await free.stop(true);
    const runEnv = { ...Bun.env, ...env, HOST: "127.0.0.1", PORT: port, WHIPPET_SECRET: "x".repeat(32) };
    const [command, ...args] = execForm(instructions.findLast((i) => i.keyword === "CMD")?.args ?? "");
    expect(command).toBe("bun");
    const server = Bun.spawn([process.execPath, ...args], { cwd: image, env: runEnv, stdout: "pipe", stderr: "pipe" });
    try {
      const reader = server.stdout.pipeThrough(new TextDecoderStream()).getReader();
      let out = "";
      while (!out.includes("listening on")) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`exited:\n${out}\n${await new Response(server.stderr).text()}`);
        out += value;
      }
      expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toContain("<p>Home</p>");
      const check = instructions.find((i) => i.keyword === "HEALTHCHECK")?.args ?? "";
      const [bun, ...checkArgs] = execForm(check);
      expect(bun).toBe("bun");
      const probe = Bun.spawn([process.execPath, ...checkArgs], { cwd: image, env: runEnv });
      expect(await probe.exited).toBe(0);
    } finally {
      server.kill();
      await server.exited;
    }
  }, 60_000);
});
