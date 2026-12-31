/**
 * `whippet task run <name>` and `whippet task list` (decision 0417): runs a task of the project in this process,
 * with the project's storage and runtime config, without starting the server.
 */
import { resolve } from "node:path";
import type { CliIo } from "../cli";
import { loadConfig } from "../config";
import { createEngine } from "../engine";
import { runTask, taskNames } from "../tasks/task";
import { parseServeArgs } from "./commands";

const USAGE =
  "Usage: whippet task run <name> [--payload <json>] [--root <dir>]\n       whippet task list [--root <dir>]";

function usage(io: CliIo, message: string): number {
  io.stderr(`whippet task: ${message}\n\n${USAGE}`);
  return 2;
}

/**
 * Runs `whippet task <list|run> ...` and returns the exit code: 0 when the task finished, 1 when it failed, 2 for
 * a usage problem. The task's result is printed as JSON.
 *
 * @example
 * ```ts
 * const code = await runTaskCommand(["run", "cleanup", "--payload", '{"days":30}'], io);
 * ```
 */
export async function runTaskCommand(args: readonly string[], io: CliIo): Promise<number> {
  const [action, ...rest] = args;
  if (action !== "run" && action !== "list") return usage(io, `unknown action ${action ?? "(none)"}.`);
  const name = action === "run" ? rest.shift() : undefined;
  if (action === "run" && (name === undefined || name.startsWith("-"))) return usage(io, "name the task to run.");
  let payload: unknown = {};
  const payloadAt = rest.indexOf("--payload");
  if (payloadAt >= 0) {
    const text = rest[payloadAt + 1];
    rest.splice(payloadAt, 2);
    try {
      payload = JSON.parse(text ?? "");
    } catch {
      return usage(io, "--payload needs JSON, such as '{\"days\":30}'.");
    }
  }
  const parsed = parseServeArgs(rest, io.cwd, false);
  if (typeof parsed === "string") return usage(io, parsed);
  // Tasks may import templates, as pages do.
  await import("../register");
  const config = await loadConfig(parsed.root);
  const root = resolve(parsed.root, config.root ?? ".");
  const engine = createEngine({ ...config, tasks: config.tasks ?? "app/tasks" }, { root, buildId: () => "task" });
  try {
    if (action === "list") {
      const names = taskNames();
      io.stdout(names.length === 0 ? "whippet task: no tasks in app/tasks." : names.join("\n"));
      return 0;
    }
    const started = performance.now();
    const result = await runTask(name ?? "", { payload });
    io.stdout(JSON.stringify(result ?? null, null, 2));
    io.stdout(`whippet task: ${name ?? ""} finished in ${String(Math.round(performance.now() - started))} ms.`);
    return 0;
  } catch (error) {
    io.stderr(`whippet task: ${name ?? ""} failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    await engine.stop();
  }
}
