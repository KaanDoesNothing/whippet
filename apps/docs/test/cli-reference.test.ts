/**
 * The CLI reference page matches the command's own help (decision 0023, item 3): every command in `whippet --help`
 * has a section, and every option, subcommand and default that `whippet <command> --help` prints appears in that
 * command's section of `reference/cli.md`. A new flag without docs fails here.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { main } from "../../../packages/whippet/src/cli";

const PAGE = readFileSync(join(import.meta.dir, "../app/content/docs/reference/cli.md"), "utf8");

/** `whippet <args>`'s stdout and exit code, without touching the project. */
async function run(args: readonly string[]): Promise<{ code: number; out: string }> {
  let out = "";
  const code = await main(args, {
    cwd: import.meta.dir,
    stdout: (text) => {
      out += `${text}\n`;
    },
    stderr: () => undefined,
  });
  return { code, out };
}

/** The page's sections by command: `## whippet down and whippet up` counts for both. */
function sections(page: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const part of page.split(/^## /m).slice(1)) {
    const [heading = "", ...body] = part.split("\n");
    // Code spans would hide a flag from a plain search; the page writes `--port <n>`, the help --port <n>.
    const text = body.join("\n").replaceAll("`", "");
    for (const match of heading.matchAll(/whippet ([\w:]+)/g)) found.set(match[1] ?? "", text);
  }
  return found;
}

const SECTIONS = sections(PAGE);

/** Each command `whippet --help` lists, by the first word of its line under "Commands:". */
function listedCommands(help: string): string[] {
  const block = help.split("Commands:\n")[1]?.split("\n\n")[0] ?? "";
  return block
    .split("\n")
    .filter((line) => /^ {2}\S/.test(line))
    .map((line) => line.trim().split(/\s/)[0] ?? "");
}

/** Options (`--port`, `-p`), subcommands (`migrate`, `list|failed`) and defaults (`default 10s`) in a help text. */
function mentions(help: string, command: string): { options: string[]; words: string[]; defaults: string[] } {
  const options = [...new Set(help.match(/(?<![\w-])--?[a-z][\w-]*/g) ?? [])].filter((option) => option !== "-");
  const words = new Set<string>();
  for (const line of help.split("\n")) {
    // `whippet jobs list|failed [--root <dir>]` and the "Commands:" lists of db and ui.
    const usage = new RegExp(`whippet ${command} ([a-z|]+)\\b`).exec(line);
    for (const word of usage?.[1]?.split("|") ?? []) words.add(word);
    const listed = /^ {2}([a-z]+)\b(?= {2,}| \[| <)/.exec(line);
    if (listed?.[1] !== undefined && help.includes("Commands:")) words.add(listed[1]);
  }
  const defaults = [...help.matchAll(/default (\w+)/g)].map((match) => `default ${match[1] ?? ""}`);
  return { options, words: [...words], defaults };
}

describe("reference/cli.md", () => {
  test("has a section for every command in whippet --help", async () => {
    const { code, out } = await run(["--help"]);
    expect(code).toBe(0);
    const commands = listedCommands(out);
    expect(commands.length).toBeGreaterThan(15);
    expect(commands.filter((command) => !SECTIONS.has(command))).toEqual([]);
  });

  const COMMANDS = [
    "dev",
    "build",
    "start",
    "init",
    "check",
    "types",
    "fmt",
    "db",
    "make:migration",
    "make",
    "ui",
    "console",
    "task",
    "jobs",
    "flags",
    "down",
    "up",
    "bench",
  ];

  for (const command of COMMANDS) {
    test(`documents every option, subcommand and default of whippet ${command} --help`, async () => {
      const { code, out } = await run([command, "--help"]);
      expect(code).toBe(0);
      expect(out).toContain("Usage: whippet");
      const section = SECTIONS.get(command);
      expect(section).toBeDefined();
      const text = section ?? "";
      const { options, words, defaults } = mentions(out, command);
      // `whippet make --help` lists kinds; the section names them in words, and `make list` shows them all.
      const expected = command === "make" ? options : [...options, ...words];
      const missing = [...expected, ...defaults].filter((mention) => !text.includes(mention));
      expect(missing).toEqual([]);
    });
  }
});
