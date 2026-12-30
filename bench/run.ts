/**
 * Benchmarks compile time and render throughput, and compares them with `bench/baseline.json`.
 *
 *   bun run bench               measure and print, compared with the baseline when there is one
 *   bun run bench -- --update   measure and write the results as the new baseline
 *   bun run bench:check         measure and fail when any result is more than 25% worse than the baseline, or the
 *                               browser runtime grew more than 10% (sizes do not vary between machines)
 *
 * Numbers depend on the machine. Record the baseline on the machine that runs the check (see bench/README.md),
 * and only publish numbers that were measured.
 */
import { plugin } from "bun";
import { cpus } from "node:os";
import { join, relative } from "node:path";
import type { Component, Context } from "../packages/whippet/src/index";
import { whippetPlugin } from "../packages/whippet/src/bun";
import { compile } from "../packages/whippet/src/compiler/index";
import { bundleRuntime } from "../packages/whippet/src/client/asset";
import { bundleNavigation } from "../packages/whippet/src/client/navigate/server";
import { parse } from "../packages/whippet/src/compiler/parser";
import { whippet } from "../packages/whippet/src/elysia";
import { escape } from "../packages/whippet/src/server/escape";

const root = join(import.meta.dir, "..");
const baselineFile = join(import.meta.dir, "baseline.json");
/** A result this much worse than the baseline fails `--check`. Override for noisy machines. */
const tolerance = Number(Bun.env.WHIPPET_BENCH_TOLERANCE ?? 0.25);
/** Growth of the browser runtime that fails `--check`. Sizes are exact, so the margin is smaller. */
const sizeTolerance = 0.1;

/** Every admin template: they cover the whole language, including live features that report WHIP9001 today. */
const compileFixtures = ["examples/admin/views", "bench/fixtures"];

/** Templates that render statically in milestone 1, with their props. */
const renderFixtures: readonly { readonly file: string; readonly props: object }[] = [
  { file: "examples/admin/views/Login.whip", props: { error: "Wrong email or password." } },
  { file: "bench/fixtures/Table.whip", props: { count: 100 } },
];

interface Result {
  /** `ms` per compile and `bytes` of gzipped runtime (lower is better), or renders per second (higher is better). */
  readonly unit: "ms" | "ops/s" | "bytes";
  readonly value: number;
}

interface Baseline {
  readonly recordedAt: string;
  readonly machine: string;
  readonly results: Readonly<Record<string, Result>>;
}

const machine = () =>
  `${process.platform} ${process.arch}, ${cpus()[0]?.model.trim() ?? "unknown CPU"}, Bun ${Bun.version}`;

/** Runs `op` repeatedly and returns the median time per call in milliseconds over five rounds. */
async function measure(op: () => unknown): Promise<number> {
  const roundNs = 200_000_000;
  for (let i = 0; i < 20; i++) await op(); // warm up the JIT
  const rounds: number[] = [];
  for (let round = 0; round < 5; round++) {
    let calls = 0;
    const start = Bun.nanoseconds();
    while (Bun.nanoseconds() - start < roundNs) {
      await op();
      calls++;
    }
    rounds.push((Bun.nanoseconds() - start) / calls / 1e6);
  }
  rounds.sort((a, b) => a - b);
  return rounds[2] ?? Number.NaN;
}

function isComponent(value: unknown): value is Component<object> {
  return typeof value === "object" && value !== null && "render" in value && typeof value.render === "function";
}

/**
 * A template of about 2,000 lines, for parser throughput on one large file: a users list repeated with different
 * names and numbers, so no work is shared between copies.
 */
function largeTemplate(): string {
  const lines = ["@props", "  users: { id: number; name: string; email: string; admin: boolean }[]", "", "main"];
  for (let i = 0; i < 200; i++) {
    lines.push(
      `  section#part${i}(aria-label="Part ${i}")`,
      `    h2 Part ${i}: {users.length} users`,
      `    @if users.length > ${i}`,
      `      ul.users(data-part={${i}})`,
      `        @for user in users key user.id`,
      `          li(.admin={user.admin} title="{user.name} <{user.email}>")`,
      `            a(href="/users/{user.id}?part=${i}") {user.name}`,
      `            | ({user.admin ? "admin" : "staff"})`,
      `    @else`,
      `      p.empty No users in part ${i}.`,
    );
  }
  return lines.join("\n");
}

/** Text that needs no escaping and text full of it, as values in a page. */
const ESCAPE_INPUTS = { plain: "user42@example.com", special: `User <42> & "friends" 'quoted'` };

/** A typical page with two layouts, through Elysia, as a browser asks for it: plain and with Brotli. */
async function httpResults(results: Record<string, Result>): Promise<void> {
  const site = join(import.meta.dir, "fixtures/site");
  // The plugin is an Elysia app itself; the root package has no Elysia of its own to wrap it in.
  const app = whippet({ secret: "b".repeat(32), production: true, root: site, pages: "pages" });
  const variants = { identity: {}, br: { "accept-encoding": "gzip, deflate, br, zstd" } };
  for (const [name, headers] of Object.entries(variants)) {
    const request = () => new Request("http://localhost/blog", { headers });
    const probe = await app.handle(request());
    if (probe.status !== 200) throw new Error(`GET /blog answered ${String(probe.status)}`);
    const ms = await measure(async () => (await app.handle(request())).arrayBuffer());
    results[`http GET /blog (${name})`] = { unit: "ops/s", value: 1000 / ms };
  }
}

async function run(): Promise<Record<string, Result>> {
  const results: Record<string, Result> = {};

  for (const dir of compileFixtures) {
    for await (const file of new Bun.Glob("**/*.whip").scan({ cwd: join(root, dir) })) {
      const path = join(root, dir, file);
      const filename = relative(root, path).replaceAll("\\", "/");
      const source = await Bun.file(path).text();
      const options = { filename, id: filename.replace(/\.whip$/, "") };
      results[`compile ${filename}`] = { unit: "ms", value: await measure(() => compile(source, options)) };
    }
  }

  const large = largeTemplate();
  results["parse generated 2,000-line template"] = {
    unit: "ms",
    value: await measure(() => parse(large, "bench/Large.whip")),
  };
  for (const [name, text] of Object.entries(ESCAPE_INPUTS)) {
    // 1,000 calls per measurement, so the timer is not most of what is measured.
    const ms = await measure(() => {
      for (let i = 0; i < 1000; i++) escape(text);
    });
    results[`escape ${name} text x1000`] = { unit: "ms", value: ms };
  }

  void plugin(whippetPlugin({ root, dev: false }));
  // Benchmarks have no request; the templates measured here never read the context.
  const context = {} as Context;
  for (const { file, props } of renderFixtures) {
    const module: unknown = await import(join(root, file));
    const component = typeof module === "object" && module !== null && "default" in module ? module.default : null;
    if (!isComponent(component)) throw new Error(`${file} does not export a component`);
    const ms = await measure(() => component.render(props, { slots: {}, context }));
    results[`render ${file}`] = { unit: "ops/s", value: 1000 / ms };
  }
  await httpResults(results);

  // What a page with a live component downloads (decision 0193): the minified runtime, gzipped as servers send it.
  results["browser runtime (gzip)"] = { unit: "bytes", value: Bun.gzipSync(await bundleRuntime()).length };
  // What every page downloads when `navigation` is on (decision 0311), live component or not.
  results["navigation script (gzip)"] = { unit: "bytes", value: Bun.gzipSync(await bundleNavigation()).length };
  return results;
}

/** How much worse `current` is than `base`, as a factor: 1.3 means 30% slower. */
const slowdown = (current: Result, base: Result) =>
  current.unit === "ops/s" ? base.value / current.value : current.value / base.value;

async function readBaseline(): Promise<Baseline | null> {
  const file = Bun.file(baselineFile);
  if (!(await file.exists())) return null;
  // Written by this script with `--update`; a hand-edited file that breaks this shape fails loudly below.
  return (await file.json()) as Baseline;
}

function report(results: Record<string, Result>, baseline: Baseline | null): string[] {
  const regressions: string[] = [];
  for (const [name, result] of Object.entries(results)) {
    const base = baseline?.results[name];
    const value =
      result.unit === "ms"
        ? `${result.value.toFixed(3)} ms`
        : `${Math.round(result.value)} ${result.unit === "bytes" ? "bytes" : "ops/s"}`;
    if (!base) {
      console.log(`${name}: ${value} (no baseline)`);
      continue;
    }
    const factor = slowdown(result, base);
    const size = result.unit === "bytes";
    const change = `${factor >= 1 ? "+" : ""}${((factor - 1) * 100).toFixed(1)}% ${size ? "size" : "time"}`;
    console.log(`${name}: ${value} (${change})`);
    if (factor > 1 + (size ? sizeTolerance : tolerance)) {
      regressions.push(
        `${name} is ${((factor - 1) * 100).toFixed(0)}% ${size ? "larger" : "slower"} than the baseline`,
      );
    }
  }
  return regressions;
}

async function main(): Promise<number> {
  const args = new Set(process.argv.slice(2));
  const check = args.has("--check");

  try {
    compile("p ready", { filename: "bench/probe.whip", id: "bench/probe" });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`bench: compiler not ready (${reason}). Nothing was measured.`);
    return check ? 1 : 0;
  }

  const baseline = await readBaseline();
  console.log(`Machine: ${machine()}`);
  if (baseline) console.log(`Baseline: ${baseline.recordedAt} on ${baseline.machine}`);
  const results = await run();

  if (args.has("--update")) {
    const next: Baseline = { recordedAt: new Date().toISOString(), machine: machine(), results };
    await Bun.write(baselineFile, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`Wrote ${relative(root, baselineFile)}`);
    return 0;
  }

  const regressions = report(results, baseline);
  if (!check) return 0;
  if (!baseline) {
    console.error("bench: no baseline recorded. Run `bun run bench -- --update` and commit bench/baseline.json.");
    return 1;
  }
  const missing = Object.keys(baseline.results).filter((name) => !(name in results));
  for (const name of missing) regressions.push(`${name} is in the baseline but was not measured`);
  for (const line of regressions) console.error(`bench: ${line}`);
  return regressions.length > 0 ? 1 : 0;
}

process.exit(await main());
