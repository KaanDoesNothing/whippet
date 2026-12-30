#!/usr/bin/env bun
/**
 * `create-whippet`: `bun create whippet my-app` runs this file (Bun hands `bun create <name>` to
 * `bunx create-<name>`). It asks for what the flags leave open, writes the project, installs it and prints what to
 * do next. Not published: whippet-lang is an unpublished experiment (decision 0220).
 */
import { createInterface } from "node:readline/promises";
import { relative, resolve } from "node:path";
import { parseArgs, USAGE } from "./args";
import { generate, GenerateError } from "./generate";
import { resolveChoices, type Ask } from "./prompts";

/** Runs a command in a folder and resolves its exit code. */
export type Run = (command: readonly string[], cwd: string) => Promise<number>;

/** Where the command reads and writes, so tests can drive it. */
export interface CreateIo {
  readonly cwd: string;
  /** Asks a question in a terminal, or `null` when there is none (then nothing is asked). */
  readonly ask: Ask | null;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly run: Run;
}

/** Quotes a path for the next-steps text when a shell would split it. */
function shellPath(path: string): string {
  return /^[\w./\\:-]+$/.test(path) ? path : `"${path}"`;
}

async function initGit(io: CreateIo, target: string): Promise<void> {
  if ((await io.run(["git", "init", "--quiet"], target)) !== 0) {
    io.stderr("git init failed; the project is there without a repository.");
    return;
  }
  const added = (await io.run(["git", "add", "--all"], target)) === 0;
  const committed =
    added && (await io.run(["git", "commit", "--quiet", "--message", "Start from create-whippet"], target)) === 0;
  if (!committed) io.stderr("Created a git repository, but could not make the first commit (is git user.name set?).");
}

/**
 * Runs `create-whippet` with the arguments after the program name and resolves the exit code: 0 when the project
 * was created, 1 when that failed, 2 for a usage problem.
 *
 * @example
 * ```ts
 * const code = await main(["my-blog", "--template", "content", "--no-install"], {
 *   cwd: process.cwd(),
 *   ask: null,
 *   stdout: console.log,
 *   stderr: console.error,
 *   run: async () => 0,
 * });
 * ```
 */
export async function main(argv: readonly string[], io: CreateIo): Promise<number> {
  const args = parseArgs(argv);
  if (typeof args === "string") {
    io.stderr(`${args}\n\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    io.stdout(USAGE);
    return 0;
  }
  const choices = await resolveChoices(args, args.yes ? null : io.ask);
  if (typeof choices === "string") {
    io.stderr(`${choices}\n\n${USAGE}`);
    return 2;
  }
  const target = resolve(io.cwd, choices.dir);
  let name: string;
  try {
    name = generate({
      target,
      template: choices.template,
      tailwind: choices.tailwind,
      ...(args.local === undefined ? {} : { local: resolve(io.cwd, args.local) }),
    }).name;
  } catch (error) {
    if (!(error instanceof GenerateError)) throw error;
    io.stderr(error.message);
    return 1;
  }
  io.stdout(`Created ${name} from the ${choices.template} template in ${target}.`);
  io.stdout("Wrote a random WHIPPET_SECRET to .env, which .gitignore keeps out of the repository.");

  let installed = false;
  if (choices.install) {
    io.stdout("Installing dependencies with bun install...");
    installed = (await io.run([process.execPath, "install"], target)) === 0;
    if (!installed) {
      io.stderr(
        "bun install failed. whippet-lang is not published yet: to try it from a checkout of the repository, " +
          "create the project again with --local <checkout>/packages/whippet.",
      );
    }
  }
  if (choices.git) await initGit(io, target);

  const cd = relative(io.cwd, target);
  const steps = [...(cd === "" ? [] : [`cd ${shellPath(cd)}`]), ...(installed ? [] : ["bun install"]), "bun run dev"];
  io.stdout(`\nNext:\n${steps.map((step) => `  ${step}`).join("\n")}\n\nThen open http://localhost:3000.`);
  io.stdout("Whippet is an experiment, built out of curiosity to see what AI can do. Expect rough edges.");
  return installed || !choices.install ? 0 : 1;
}

/** Runs a command with the terminal attached, for `bun install` and `git`. */
const runInherit: Run = async (command, cwd) => {
  try {
    const child = Bun.spawn([...command], { cwd, stdio: ["ignore", "inherit", "inherit"] });
    return await child.exited;
  } catch {
    // A missing program (git not installed) is a failed step, not a crash.
    return 127;
  }
};

if (import.meta.main) {
  const interactive = process.stdin.isTTY && process.stdout.isTTY;
  const readline = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  const code = await main(process.argv.slice(2), {
    cwd: process.cwd(),
    ask: readline === null ? null : (question) => readline.question(question),
    stdout: (text) => {
      console.log(text);
    },
    stderr: (text) => {
      console.error(text);
    },
    run: runInherit,
  });
  readline?.close();
  process.exit(code);
}
