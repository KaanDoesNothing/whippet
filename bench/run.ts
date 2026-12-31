/**
 * Benchmarks compile time and render throughput, and compares them with `bench/baseline.json`.
 *
 *   bun run bench               measure and print, compared with the baseline when there is one
 *   bun run bench -- --update   measure and write the results as the new baseline
 *   bun run bench:check         measure and fail when a timed result is more than 25% slower than the baseline beyond
 *                               doubt, twice in a row, or the browser runtime grew more than 10%
 *
 * Times are compared relative to a fixed calibration workload timed between the samples (decisions 0340 to 0344),
 * so one baseline serves a quiet desktop, a busy one and a CI runner. Sizes are compared exactly.
 */
import { plugin } from "bun";
import { cpus } from "node:os";
import { join, relative } from "node:path";
import type { Component, Context } from "../packages/whippet/src/index";
import { whippetPlugin } from "../packages/whippet/src/bun";
import { compile } from "../packages/whippet/src/compiler/index";
import { bundleRuntimeFiles } from "../packages/whippet/src/client/asset";
import { resolvePageModules } from "../packages/whippet/src/client/bundle";
import { bundleNavigationFiles } from "../packages/whippet/src/client/navigate/server";
import { bundlePush } from "../packages/whippet/src/realtime/push-asset";
import { bundleHelper } from "../packages/whippet/src/client/ui/asset";
import { parse } from "../packages/whippet/src/compiler/parser";
import { whippet } from "../packages/whippet/src/elysia";
import { escape } from "../packages/whippet/src/server/escape";
import { telemetryConfig } from "../packages/whippet/src/telemetry/config";
import { startTelemetry, stopTelemetry } from "../packages/whippet/src/telemetry/runtime";
import { calibrate, measure, type Measurement, type Op } from "./measure";
import { clearlySlower, medianHalfWidth, type Summary } from "./stats";

const root = join(import.meta.dir, "..");
// One baseline per kind of machine: relative speeds differ between CPUs even after calibration (decision 0342).
// WHIPPET_BENCH_BASELINE names a file, or a folder holding one file per CPU model (CI, whose runners vary; 0646).
const cpuSlug = (cpus()[0]?.model ?? "unknown")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "");
const baselineSetting = Bun.env.WHIPPET_BENCH_BASELINE;
const perCpu = baselineSetting !== undefined && !baselineSetting.endsWith(".json");
const defaultBaseline = join(import.meta.dir, "baseline.json");
const baselineFile =
  baselineSetting === undefined
    ? defaultBaseline
    : perCpu
      ? join(root, baselineSetting, `${cpuSlug}.json`)
      : join(root, baselineSetting);
/** A result this much slower than the baseline (and clearly so) fails `--check`. Do not raise it to pass a check. */
const tolerance = Number(Bun.env.WHIPPET_BENCH_TOLERANCE ?? 0.25);
/** Growth of the browser runtime that fails `--check`. Sizes are exact, so the margin is smaller. */
const sizeTolerance = 0.1;
/** Written into the baseline; a baseline recorded by another method cannot be compared and must be re-recorded. */
const METHOD = "calibrated-median-v1";

/** Every admin template: they cover the whole language, including live features that report WHIP9001 today. */
const compileFixtures = ["examples/admin/views", "bench/fixtures"];

/** Templates that render statically in milestone 1, with their props. */
const renderFixtures: readonly { readonly file: string; readonly props: object }[] = [
  { file: "examples/admin/views/Login.whip", props: { error: "Wrong email or password." } },
  { file: "bench/fixtures/Table.whip", props: { count: 100 } },
];

/** A timed benchmark: `ms` per call, or calls per second (`ops/s`). Lower time is better either way. */
interface TimedEntry {
  readonly name: string;
  readonly unit: "ms" | "ops/s";
  readonly op: Op;
  /** Runs before the entry is measured, such as turning telemetry on for it alone. */
  readonly before?: () => void;
  /** Runs after it was measured. */
  readonly after?: () => Promise<void>;
}

/** A timed result as stored in the baseline. */
interface TimedResult {
  readonly unit: "ms" | "ops/s";
  /** Median milliseconds per call, or calls per second, for reading; the check uses `relative`. */
  readonly value: number;
  /** Median, MAD and count of the per-sample times divided by the calibration time around them. */
  readonly relative: Summary;
}

/** A size in bytes, compared exactly. */
interface SizeResult {
  readonly unit: "bytes";
  readonly value: number;
}

type Result = TimedResult | SizeResult;

interface Baseline {
  readonly recordedAt: string;
  readonly machine: string;
  readonly method?: string;
  /** Milliseconds per run of the calibration workload when the baseline was recorded. */
  readonly calibration?: Summary;
  readonly results: Readonly<Record<string, Result>>;
}

const machine = () =>
  `${process.platform} ${process.arch}, ${cpus()[0]?.model.trim() ?? "unknown CPU"}, Bun ${Bun.version}`;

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

/**
 * The same page with telemetry (decision 0729): the hooks installed but telemetry stopped (the cost of "off"), and
 * on, every request traced and exported over OTLP/HTTP JSON to a local sink, or traced but not sampled. Measured one
 * at a time: telemetry is process-wide, so it is on only while its own entries run.
 */
async function telemetryEntries(): Promise<TimedEntry[]> {
  const sink = Bun.serve({ port: 0, fetch: () => Response.json({}) });
  const site = join(import.meta.dir, "fixtures/site");
  const telemetry = { serviceName: "bench", endpoint: sink.url.origin, metrics: false } as const;
  const app = whippet({ secret: "b".repeat(32), production: true, root: site, pages: "pages", telemetry });
  await stopTelemetry();
  const quiet = { warn: () => undefined, info: () => undefined };
  const start = (sampleRate: number) => () => {
    startTelemetry(telemetryConfig({ ...telemetry, sampleRate }, {}), quiet);
  };
  const op = async () => (await app.handle(new Request("http://localhost/blog"))).arrayBuffer();
  return [
    { name: "http GET /blog (telemetry off)", unit: "ops/s", op },
    { name: "http GET /blog (traced, exported)", unit: "ops/s", op, before: start(1), after: stopTelemetry },
    { name: "http GET /blog (traced, not sampled)", unit: "ops/s", op, before: start(0), after: stopTelemetry },
  ];
}

/** A typical page with two layouts, through Elysia, as a browser asks for it: plain and with Brotli. */
async function httpEntries(): Promise<TimedEntry[]> {
  const site = join(import.meta.dir, "fixtures/site");
  // The plugin is an Elysia app itself; the root package has no Elysia of its own to wrap it in.
  const app = whippet({ secret: "b".repeat(32), production: true, root: site, pages: "pages" });
  const variants = { identity: {}, br: { "accept-encoding": "gzip, deflate, br, zstd" } };
  const entries: TimedEntry[] = [];
  for (const [name, headers] of Object.entries(variants)) {
    const request = () => new Request("http://localhost/blog", { headers });
    const probe = await app.handle(request());
    if (probe.status !== 200) throw new Error(`GET /blog answered ${String(probe.status)}`);
    entries.push({
      name: `http GET /blog (${name})`,
      unit: "ops/s",
      op: async () => (await app.handle(request())).arrayBuffer(),
    });
  }
  // Time to first byte of a page whose 50 ms load is deferred: the shell, not the load (decision 0741).
  const stream = () => new Request("http://localhost/stream", { headers: variants.br });
  const probe = await app.handle(new Request("http://localhost/stream"));
  if (!(await probe.text()).includes("data-w-chunk")) throw new Error("GET /stream did not stream");
  entries.push({
    name: "http GET /stream first bytes (50 ms load deferred, br)",
    unit: "ms",
    op: async () => {
      const reader = (await app.handle(stream())).body?.getReader();
      await reader?.read();
      await reader?.cancel();
    },
  });
  return entries;
}

/** Every timed benchmark, set up and ready to call. */
async function timedEntries(): Promise<TimedEntry[]> {
  const entries: TimedEntry[] = [];
  for (const dir of compileFixtures) {
    for await (const file of new Bun.Glob("**/*.whip").scan({ cwd: join(root, dir) })) {
      const path = join(root, dir, file);
      const filename = relative(root, path).replaceAll("\\", "/");
      const source = await Bun.file(path).text();
      const options = { filename, id: filename.replace(/\.whip$/, "") };
      entries.push({ name: `compile ${filename}`, unit: "ms", op: () => compile(source, options) });
    }
  }

  const large = largeTemplate();
  entries.push({ name: "parse generated 2,000-line template", unit: "ms", op: () => parse(large, "bench/Large.whip") });
  for (const [name, text] of Object.entries(ESCAPE_INPUTS)) {
    // 1,000 calls per call of the op, so the entry's numbers stay comparable with earlier baselines.
    entries.push({
      name: `escape ${name} text x1000`,
      unit: "ms",
      op: () => {
        let length = 0;
        for (let i = 0; i < 1000; i++) length += escape(text).length;
        return length;
      },
    });
  }

  void plugin(whippetPlugin({ root, dev: false }));
  // Benchmarks have no request; the templates measured here never read the context.
  const context = {} as Context;
  for (const { file, props } of renderFixtures) {
    const module: unknown = await import(join(root, file));
    const component = typeof module === "object" && module !== null && "default" in module ? module.default : null;
    if (!isComponent(component)) throw new Error(`${file} does not export a component`);
    entries.push({ name: `render ${file}`, unit: "ops/s", op: () => component.render(props, { slots: {}, context }) });
  }
  entries.push(...(await httpEntries()));
  entries.push(...(await telemetryEntries()));
  return entries;
}

/**
 * A module that page bundles carry only when a component needs it (`whippet:fetch`, `whippet:template` and its
 * pieces), minified, resolved as page bundles resolve it: what the runtime exports is not counted (decision 0682).
 */
async function bundlePageModule(file: string): Promise<string> {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, "../packages/whippet/src/client", file)],
    target: "browser",
    format: "esm",
    minify: true,
    plugins: [
      {
        name: "whippet-page",
        setup: (build) => {
          resolvePageModules(build, "./runtime.js");
        },
      },
    ],
  });
  const output = result.outputs[0];
  if (output === undefined) throw new Error(`bench: could not bundle ${file}.`);
  return output.text();
}

/** Sizes that every page with a live component, or with navigation, downloads. */
async function sizes(): Promise<Record<string, SizeResult>> {
  const runtime = await bundleRuntimeFiles();
  // Each lazy chunk of the runtime (decision 0612), loaded only by pages that use it.
  const chunks = Object.fromEntries(
    runtime.chunks.map((chunk): [string, SizeResult] => [
      `runtime chunk ${chunk.name} (gzip)`,
      { unit: "bytes", value: Bun.gzipSync(chunk.code).length },
    ]),
  );
  const navigation = await bundleNavigationFiles();
  // Each lazy chunk of the navigation script (decision 0647), loaded only by pages that use it.
  const navigationChunks = Object.fromEntries(
    navigation.chunks.map((chunk): [string, SizeResult] => [
      `navigation chunk ${chunk.name} (gzip)`,
      { unit: "bytes", value: Bun.gzipSync(chunk.code).length },
    ]),
  );
  return {
    // What a page with a live component downloads (decision 0193): the minified runtime's core (decision 0613),
    // gzipped as servers send it.
    "browser runtime (gzip)": { unit: "bytes", value: Bun.gzipSync(runtime.code).length },
    ...chunks,
    // What every page downloads when `navigation` is on (decision 0311), live component or not.
    "navigation script (gzip)": { unit: "bytes", value: Bun.gzipSync(navigation.code).length },
    ...navigationChunks,
    // What a page with a listening live component downloads on top of the runtime (decision 0424).
    "push script (gzip)": { unit: "bytes", value: Bun.gzipSync(await bundlePush()).length },
    // What every page downloads with `toasts: true`, and pages that list a `data-shortcut` (decision 0517).
    "toasts script (gzip)": { unit: "bytes", value: Bun.gzipSync(await bundleHelper("toasts")).length },
    "shortcuts script (gzip)": { unit: "bytes", value: Bun.gzipSync(await bundleHelper("shortcuts")).length },
    // What a page bundle adds for `fetch` lines and for client-rendered @if/@for blocks (decision 0505).
    "fetch helpers (gzip)": { unit: "bytes", value: Bun.gzipSync(await bundlePageModule("fetch.ts")).length },
    "client block helpers (gzip)": { unit: "bytes", value: Bun.gzipSync(await bundlePageModule("template.ts")).length },
    // Pieces of the block helpers, imported only by modules whose blocks need them (decision 0682).
    "client block dynamic tags (gzip)": {
      unit: "bytes",
      value: Bun.gzipSync(await bundlePageModule("template-tag.ts")).length,
    },
    "client block spread joins (gzip)": {
      unit: "bytes",
      value: Bun.gzipSync(await bundlePageModule("template-spread.ts")).length,
    },
  };
}

/** Four significant digits: enough for a 25% threshold, short enough to read in the baseline file. */
const round = (value: number) => Number(value.toPrecision(4));

const roundSummary = (summary: Summary): Summary => ({
  median: round(summary.median),
  mad: round(summary.mad),
  samples: summary.samples,
});

function timedResult(unit: TimedEntry["unit"], measurement: Measurement): TimedResult {
  const ms = measurement.ms.median;
  return { unit, value: round(unit === "ms" ? ms : 1000 / ms), relative: roundSummary(measurement.relative) };
}

/** The spread of a result as a percentage of its median, for printing. */
const spread = (summary: Summary) =>
  `±${((medianHalfWidth(summary.mad, summary.samples) / summary.median) * 100).toFixed(1)}%`;

const show = (result: Result) =>
  result.unit === "ms"
    ? `${result.value.toFixed(3)} ms ${spread(result.relative)}`
    : result.unit === "ops/s"
      ? `${Math.round(result.value)} ops/s ${spread(result.relative)}`
      : `${String(result.value)} bytes`;

const percent = (factor: number) => `${factor >= 1 ? "+" : ""}${((factor - 1) * 100).toFixed(1)}%`;

/** A timed result's verdict against the baseline: how much slower relative to the calibration, and whether it fails. */
function judge(current: TimedResult, base: TimedResult): { readonly factor: number; readonly regressed: boolean } {
  const factor = current.relative.median / base.relative.median;
  return { factor, regressed: factor > 1 + tolerance && clearlySlower(current.relative, base.relative) };
}

/** The main baseline, read for its sizes only. */
async function readSizeBaseline(): Promise<Baseline | null> {
  const file = Bun.file(defaultBaseline);
  // Written by this script with `--update`.
  return (await file.exists()) ? ((await file.json()) as Baseline) : null;
}

async function readBaseline(): Promise<Baseline | null> {
  const file = Bun.file(baselineFile);
  if (!(await file.exists())) return null;
  // Written by this script with `--update`; a hand-edited file that breaks this shape fails loudly below.
  return (await file.json()) as Baseline;
}

/**
 * Measures every entry, compares it with the baseline as it goes, and measures a flagged entry once more: only a
 * result flagged twice in a row is a regression, so one burst of load elsewhere cannot fail the check.
 */
async function measureAll(
  entries: readonly TimedEntry[],
  baseline: Baseline | null,
): Promise<{ readonly results: Record<string, Result>; readonly regressions: string[] }> {
  const results: Record<string, Result> = {};
  const regressions: string[] = [];
  for (const entry of entries) {
    entry.before?.();
    let result = timedResult(entry.unit, await measure(entry.op));
    const base = baseline?.results[entry.name];
    if (!base || base.unit === "bytes") {
      console.log(`${entry.name}: ${show(result)} (no baseline)`);
      results[entry.name] = result;
      await entry.after?.();
      continue;
    }
    let verdict = judge(result, base);
    if (verdict.regressed) {
      console.log(`${entry.name}: ${show(result)} (${percent(verdict.factor)} time, clearly slower; measuring again)`);
      result = timedResult(entry.unit, await measure(entry.op));
      verdict = judge(result, base);
    }
    console.log(`${entry.name}: ${show(result)} (${percent(verdict.factor)} time)`);
    if (verdict.regressed) {
      regressions.push(`${entry.name} is ${((verdict.factor - 1) * 100).toFixed(0)}% slower than the baseline`);
    }
    results[entry.name] = result;
    await entry.after?.();
  }
  return { results, regressions };
}

function compareSizes(current: Record<string, SizeResult>, baseline: Baseline | null): string[] {
  const regressions: string[] = [];
  for (const [name, result] of Object.entries(current)) {
    const base = baseline?.results[name];
    if (base?.unit !== "bytes") {
      console.log(`${name}: ${show(result)} (no baseline)`);
      continue;
    }
    const factor = result.value / base.value;
    console.log(`${name}: ${show(result)} (${percent(factor)} size)`);
    if (factor > 1 + sizeTolerance) {
      regressions.push(`${name} is ${((factor - 1) * 100).toFixed(0)}% larger than the baseline`);
    }
  }
  return regressions;
}

async function main(): Promise<number> {
  const args = new Set(process.argv.slice(2));
  const check = args.has("--check");
  const update = args.has("--update");

  try {
    compile("p ready", { filename: "bench/probe.whip", id: "bench/probe" });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`bench: compiler not ready (${reason}). Nothing was measured.`);
    return check ? 1 : 0;
  }

  const stored = await readBaseline();
  console.log(`Machine: ${machine()}`);
  if (stored) console.log(`Baseline: ${stored.recordedAt} on ${stored.machine}`);
  const comparable = stored?.method === METHOD && stored.calibration !== undefined;
  if (stored && !comparable && !update) {
    console.error("bench: the baseline was recorded by an older method. Run `bun run bench -- --update`.");
    if (check) return 1;
  }
  const baseline = !update && comparable ? stored : null;

  const speed = await calibrate();
  const against = baseline?.calibration;
  console.log(
    `Calibration: ${speed.median.toFixed(3)} ms per run ${spread(speed)}` +
      (against
        ? ` (baseline ${against.median.toFixed(3)} ms: this machine is ${(speed.median / against.median).toFixed(2)}x as slow right now)`
        : ""),
  );

  const measured = await measureAll(await timedEntries(), baseline);
  const currentSizes = await sizes();
  // Sizes are the same on every machine, so they always compare with the main baseline: a per-CPU timing file
  // (decision 0646) can never raise a size budget on its own.
  const sizeBaseline = baselineFile === defaultBaseline ? baseline : await readSizeBaseline();
  const sizeRegressions = compareSizes(currentSizes, sizeBaseline);
  const results: Record<string, Result> = { ...measured.results, ...currentSizes };

  if (update) {
    const next: Baseline = {
      recordedAt: new Date().toISOString(),
      machine: machine(),
      method: METHOD,
      calibration: roundSummary(speed),
      results,
    };
    await Bun.write(baselineFile, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`Wrote ${relative(root, baselineFile)}`);
    return 0;
  }
  if (!check) return 0;
  if (!baseline && perCpu) {
    // Timings are only comparable on the CPU model they were recorded on; sizes are the same everywhere.
    console.log(`bench: no timing baseline for this CPU (${relative(root, baselineFile)}); checking sizes only.`);
    console.log("bench: record one with the 'Record benchmark baseline' workflow (decision 0646).");
    for (const line of sizeRegressions) console.error(`bench: ${line}`);
    return sizeRegressions.length > 0 ? 1 : 0;
  }
  if (!baseline) {
    console.error("bench: no baseline recorded. Run `bun run bench -- --update` and commit bench/baseline.json.");
    return 1;
  }
  const regressions = [...measured.regressions, ...sizeRegressions];
  for (const name of Object.keys(baseline.results).filter((key) => !(key in results))) {
    regressions.push(`${name} is in the baseline but was not measured`);
  }
  for (const line of regressions) console.error(`bench: ${line}`);
  return regressions.length > 0 ? 1 : 0;
}

process.exit(await main());
