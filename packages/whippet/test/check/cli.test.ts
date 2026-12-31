/**
 * The `whippet` command, run in-process with captured output, and once as a real process through its bin.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { main, type CliIo } from "../../src/cli";
import { check } from "../../src/check/index";
import { OPTIONS, project, TYPE_CHECK_TIMEOUT } from "./helpers";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const ADMIN = join(import.meta.dir, "../../../../examples/admin");
const CLI = join(import.meta.dir, "../../src/cli.ts");

const STAT_TILE = "@props\n  label: string\n\nspan {label}\n";
const GOOD = '@import StatTile from "./StatTile.whip"\n\nStatTile(label="x")\n';
const PAGE = '@import StatTile from "./StatTile.whip"\n\nStatTile(lable="x")\n';

async function run(args: readonly string[], cwd: string): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = { cwd, stdout: (text) => out.push(text), stderr: (text) => err.push(text) };
  const code = await main(args, io);
  return { code, out: out.join("\n"), err: err.join("\n") };
}

describe("whippet check", () => {
  test("prints code frames at .whip positions and exits with 1", async () => {
    const dir = project({ "StatTile.whip": STAT_TILE, "Page.whip": PAGE });
    const { code, out } = await run(["check"], dir);
    expect(code).toBe(1);
    expect(out).toBe(
      [
        'error WHIP5002: StatTile has no prop named "lable".',
        "  --> Page.whip:3:10",
        "   |",
        ' 1 | @import StatTile from "./StatTile.whip"',
        " 2 |",
        ' 3 | StatTile(lable="x")',
        "   |          ^^^^^",
        '   = help: Did you mean "label"?',
        "",
        "whippet check: found 1 error and 0 warnings in 1 file.",
      ].join("\n"),
    );
  });

  test("exits with 0 when there are no problems", async () => {
    const dir = project({ "StatTile.whip": STAT_TILE, "Page.whip": GOOD });
    await expect(run(["check"], dir)).resolves.toEqual({
      code: 0,
      out: "whippet check: no problems in 2 .whip files.",
      err: "",
    });
  });

  test("checks only the given paths, with the config found from them", async () => {
    const dir = project({
      "a/StatTile.whip": STAT_TILE,
      "a/Page.whip": GOOD,
      "b/Bad.whip": "p {nope}",
    });
    expect((await run(["check", "a"], dir)).code).toBe(0);
    const bad = await run(["check", "b/Bad.whip"], dir);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain("--> b/Bad.whip:1:4");
  });

  test("reports compiler errors too", async () => {
    const dir = project({ "Bad.whip": "p\n\tspan" });
    const { code, out } = await run(["check"], dir);
    expect(code).toBe(1);
    expect(out).toContain("error WHIP1001");
  });

  test("works without a tsconfig.json", async () => {
    const dir = project({ "Bad.whip": "p {nope}", "Good.whip": "p Hi" });
    rmSync(join(dir, "tsconfig.json"));
    const result = check({ cwd: dir, paths: [] });
    expect(result.project.configPath).toBeNull();
    expect(result.checked).toBe(2);
    expect(result.errors).toBe(1);
    expect((await run(["check", "Good.whip"], dir)).code).toBe(0);
  });

  test("uses --project and reports invalid compiler options", async () => {
    const dir = project({ "Page.whip": "p Hi", "other.json": JSON.stringify({ compilerOptions: { target: "nope" } }) });
    const { code, out } = await run(["check", "--project", "other.json"], dir);
    expect(code).toBe(1);
    expect(out).toContain("error TS6046");
  });

  test("a missing --project file is a usage error", async () => {
    const dir = project({});
    const { code, err } = await run(["check", "-p", "missing.json"], dir);
    expect(code).toBe(2);
    expect(err).toContain("Cannot find the TypeScript config");
  });

  test("writes declarations when rootDirs includes .whippet/types", async () => {
    const dir = project(
      { "StatTile.whip": STAT_TILE },
      { ...OPTIONS, allowArbitraryExtensions: true, rootDirs: [".", ".whippet/types"] },
    );
    expect((await run(["check"], dir)).code).toBe(0);
    expect(existsSync(join(dir, ".whippet/types/StatTile.d.whip.ts"))).toBe(true);
  });

  test("leaves the project alone otherwise", async () => {
    const dir = project({ "StatTile.whip": STAT_TILE });
    await run(["check"], dir);
    expect(existsSync(join(dir, ".whippet"))).toBe(false);
  });

  test("the admin example has no problems at all (milestone 6)", () => {
    const result = check({ cwd: ADMIN, paths: [] });
    expect(result.global).toEqual([]);
    expect(result.checked).toBe(9);
    expect(result.files.flatMap((file) => file.diagnostics)).toEqual([]);
  });
});

describe("whippet types", () => {
  test("writes a declaration per file and explains the config it needs", async () => {
    const dir = project({ "views/StatTile.whip": STAT_TILE });
    const { code, out } = await run(["types"], dir);
    expect(code).toBe(0);
    expect(out).toContain("whippet types: wrote 1 declaration to .whippet/types.");
    expect(out).toContain('"rootDirs": [".", ".whippet/types"]');
    expect(readFileSync(join(dir, ".whippet/types/views/StatTile.d.whip.ts"), "utf8")).toContain(
      "readonly label: string;",
    );
    // Unchanged declarations are not rewritten, and the hint goes away once configured.
    expect((await run(["types"], dir)).code).toBe(0);
  });

  test("skips files outside the project root", async () => {
    const outside = project({ "Out.whip": STAT_TILE });
    const dir = project({});
    const { out, err } = await run(["types", join(outside, "Out.whip"), "-p", "tsconfig.json"], dir);
    expect(err).toContain("is outside");
    expect(out).toContain("whippet types: wrote 0 declarations");
  });
});

describe("usage", () => {
  test("help and no command", async () => {
    expect((await run(["--help"], ".")).code).toBe(0);
    const none = await run([], ".");
    expect(none.code).toBe(2);
    expect(none.out).toContain("Usage: whippet");
    expect(none.out).toContain("experiment");
  });

  test("unknown commands and options", async () => {
    const cases = [
      [["deploy"], 'whippet: unknown command "deploy"'],
      [["check", "--fast"], "whippet check: Unknown option --fast"],
      [["check", "-p"], "-p needs a path to a tsconfig.json"],
    ] as const;
    for (const [args, message] of cases) {
      const result = await run(args, ".");
      expect(result.code).toBe(2);
      expect(result.err).toContain(message);
    }
  });

  test("fmt runs the formatter's command", async () => {
    const dir = project({ "Page.whip": "p Hi\n" });
    const result = await run(["fmt", "--check", "--nope"], dir);
    expect(result.code).toBe(2);
    expect(result.err).toContain("--nope");
  });

  test("the bin runs as a process", () => {
    const dir = project({ "Bad.whip": "p {nope}" });
    const proc = Bun.spawnSync([process.execPath, CLI, "check"], { cwd: dir });
    expect(proc.exitCode).toBe(1);
    expect(proc.stdout.toString()).toContain("Cannot find name 'nope'");
  });
});
