import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { main, type CreateIo } from "../src/cli";

const scratch = mkdtempSync(join(tmpdir(), "create-whippet-cli-"));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** Runs the command with recorded output and commands; `exit` decides each command's exit code. */
async function run(
  argv: string[],
  exit: (command: readonly string[]) => number = () => 0,
  ask: CreateIo["ask"] = null,
) {
  const out: string[] = [];
  const err: string[] = [];
  const commands: string[] = [];
  const code = await main(argv, {
    cwd: scratch,
    ask,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    run: (command, cwd) => {
      commands.push(`${command.slice(command[0] === process.execPath ? 1 : 0).join(" ")} @ ${cwd}`);
      return Promise.resolve(exit(command));
    },
  });
  return { code, out: out.join("\n"), err: err.join("\n"), commands };
}

describe("create-whippet", () => {
  test("creates, installs and prints the next steps", async () => {
    const result = await run(["first", "--template", "minimal"]);
    expect(result.code).toBe(0);
    expect(result.commands).toEqual([`install @ ${join(scratch, "first")}`]);
    expect(result.out).toContain("Created first from the minimal template");
    expect(result.out).toContain("Next:\n  cd first\n  bun run dev\n");
    expect(result.out).toContain("experiment");
    expect(existsSync(join(scratch, "first", ".env"))).toBe(true);
  });

  test("--no-install leaves bun install in the next steps; --git makes a repository with a first commit", async () => {
    const result = await run(["my app", "--no-install", "--git"]);
    expect(result.code).toBe(0);
    const at = ` @ ${join(scratch, "my app")}`;
    expect(result.commands).toEqual([
      `git init --quiet${at}`,
      `git add --all${at}`,
      `git commit --quiet --message Start from create-whippet${at}`,
    ]);
    expect(result.out).toContain('Next:\n  cd "my app"\n  bun install\n  bun run dev\n');
  });

  test("a failed install explains --local and exits with 1; a failed commit is only a note", async () => {
    const result = await run(["second", "--git"], (command) => (command.includes("install") ? 1 : 0));
    expect(result.code).toBe(1);
    // Run from this checkout, the command to copy is complete (decision 0875); no misleading next steps follow.
    const cli = relative(scratch, join(import.meta.dir, "../src/cli.ts"));
    const local = relative(scratch, join(import.meta.dir, "../../whippet"));
    expect(result.err).toContain("Delete second, then create it again with --local:");
    expect(result.err).toContain(`bun ${cli} second --template minimal --git --yes --local ${local}`);
    expect(result.out).not.toContain("Next:");
    expect(result.commands).toEqual([`install @ ${join(scratch, "second")}`]);
    const noCommit = await run(["third", "--git", "--no-install"], (command) => (command.includes("commit") ? 1 : 0));
    expect(noCommit.code).toBe(0);
    expect(noCommit.err).toContain("could not make the first commit");
    const noGit = await run(["fourth", "--git", "--no-install"], () => 127);
    expect(noGit.err).toContain("git init failed");
  });

  test("asks in a terminal, unless --yes", async () => {
    const answers = ["asked", "3", "n", "n", "n"];
    const result = await run(
      [],
      () => 0,
      (question) => Promise.resolve(answers.shift() ?? question),
    );
    expect(result.code).toBe(0);
    expect(result.out).toContain("Created asked from the app template");
    const yes = await run(
      ["-y"],
      () => 0,
      () => Promise.reject(new Error("must not ask")),
    );
    expect(yes.code).toBe(2);
    expect(yes.err).toStartWith("Name the folder");
  });

  test("usage problems exit with 2, help with 0, an existing project with 1", async () => {
    expect((await run(["--nope"])).code).toBe(2);
    expect((await run([])).err).toContain("Usage: bun create whippet");
    const help = await run(["--help"]);
    expect(help.code).toBe(0);
    expect(help.out).toContain("--template <name>");
    const again = await run(["first"]);
    expect(again.code).toBe(1);
    expect(again.err).toContain("is not empty");
  });
});
