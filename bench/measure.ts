/**
 * Timing for `bench/run.ts` (decision 0340): warm-up, batches of calls long enough to time, and a fixed calibration
 * workload timed between the samples so every sample can be expressed relative to the machine's speed at that moment.
 */
import { summarize, type Summary } from "./stats";

/** An operation to time. It may return a promise, which is awaited. */
export type Op = () => unknown;

/** Samples per measurement. With 41 samples a MAD of 10% gives a 99% interval of about ±7.5% around the median. */
export const SAMPLES = 41;
/** Minimum length of one timed sample of an entry: far above timer resolution and per-call overhead. */
const SAMPLE_MS = 10;
/** Minimum length of one timed calibration sample. */
const CALIBRATION_SAMPLE_MS = 4;
/** Warm-up before measuring, so the JIT has compiled the hot paths. */
const WARMUP_MS = 150;
const WARMUP_CALLS = 10;

/** Text for the calibration workload: built once, never changes. */
const CALIBRATION_TEXT = Array.from({ length: 500 }, (_, i) => `w${String((i * 7919) % 1009)}<&"`).join(" ");

/**
 * The fixed calibration workload: tokenizing, small objects, a `Map`, string building, a regular expression,
 * sorting and JSON, the kinds of work the compiler and renderer do, without any Whippet code. Its time tells how fast
 * the machine is right now. Changing it invalidates every recorded baseline.
 *
 * @example
 * calibrationWork(); // 34555 (a checksum, so the work cannot be skipped)
 */
export function calibrationWork(): number {
  const counts = new Map<string, number>();
  const tokens: { readonly text: string; readonly at: number }[] = [];
  let at = 0;
  for (const text of CALIBRATION_TEXT.split(" ")) {
    tokens.push({ text, at });
    at += text.length + 1;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  const html = tokens
    .map((token) => `<li data-at="${String(token.at)}">${token.text}</li>`)
    .join("")
    .replace(/[<>&"]/g, (char) => `&#${String(char.charCodeAt(0))};`);
  const sorted = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return html.length + sorted.length + JSON.stringify(sorted.slice(0, 50)).length;
}

/** Keeps results alive so no engine can drop the calls that produced them. */
let sink = 0;

function consume(value: unknown): void {
  if (typeof value === "number") sink = (sink + value) % 1_000_003;
  else if (value !== undefined) sink = (sink + 1) % 1_000_003;
}

/** Times `calls` calls of an operation and returns milliseconds per call. */
type Timer = (calls: number) => Promise<number>;

/**
 * A timer for `op`. Synchronous operations run in a plain loop, so microtask overhead is not part of their time;
 * operations that return a promise are awaited one after another.
 */
async function timerFor(op: Op): Promise<Timer> {
  const first = op();
  if (first instanceof Promise) {
    consume(await first);
    return async (calls) => {
      const start = Bun.nanoseconds();
      for (let i = 0; i < calls; i++) consume(await op());
      return (Bun.nanoseconds() - start) / calls / 1e6;
    };
  }
  consume(first);
  return (calls) => {
    const start = Bun.nanoseconds();
    for (let i = 0; i < calls; i++) consume(op());
    return Promise.resolve((Bun.nanoseconds() - start) / calls / 1e6);
  };
}

/** Warms `timer` up and returns how many calls make one sample of at least `sampleMs`. */
async function warmUp(timer: Timer, sampleMs: number): Promise<number> {
  const start = Bun.nanoseconds();
  let calls = 0;
  let perCall = Number.POSITIVE_INFINITY;
  while (calls < WARMUP_CALLS || Bun.nanoseconds() - start < WARMUP_MS * 1e6) {
    perCall = await timer(1);
    calls++;
  }
  // The last single call, after warm-up, is the best estimate of one call's cost.
  let batch = Math.max(1, Math.ceil(sampleMs / Math.max(perCall, 1e-6)));
  // Re-check with a full batch: single calls of tiny operations are dominated by the timer.
  const measured = await timer(batch);
  batch = Math.max(1, Math.ceil(sampleMs / Math.max(measured, 1e-6)));
  return batch;
}

const calibrationTimer: Timer = (calls) => {
  const start = Bun.nanoseconds();
  for (let i = 0; i < calls; i++) consume(calibrationWork());
  return Promise.resolve((Bun.nanoseconds() - start) / calls / 1e6);
};

let calibrationBatch = 0;

async function calibrationSample(): Promise<number> {
  if (calibrationBatch === 0) calibrationBatch = await warmUp(calibrationTimer, CALIBRATION_SAMPLE_MS);
  return calibrationTimer(calibrationBatch);
}

/**
 * Times the calibration workload alone: milliseconds per run, to compare the machine's speed with the baseline's.
 *
 * @example
 * const { median } = await calibrate(); // about 0.6 ms on the baseline machine
 */
export async function calibrate(): Promise<Summary> {
  Bun.gc(true);
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i++) samples.push(await calibrationSample());
  return summarize(samples);
}

/** One entry's measurement: plain milliseconds per call, and the same relative to the calibration workload. */
export interface Measurement {
  /** Milliseconds per call. */
  readonly ms: Summary;
  /** Each sample divided by the calibration time around it: how many calibration runs one call costs. */
  readonly relative: Summary;
}

/**
 * Measures `op`: garbage collection, warm-up, then {@link SAMPLES} samples of at least 10 ms each, with a calibration
 * sample before the first and after every one. Each sample is divided by the mean of the calibration samples on
 * either side, so a moment when another process takes the CPU slows both and cancels out.
 *
 * @example
 * const { relative } = await measure(() => compile(source, options));
 */
export async function measure(op: Op): Promise<Measurement> {
  Bun.gc(true);
  const timer = await timerFor(op);
  const batch = await warmUp(timer, SAMPLE_MS);
  const ms: number[] = [];
  const relative: number[] = [];
  let before = await calibrationSample();
  for (let i = 0; i < SAMPLES; i++) {
    const sample = await timer(batch);
    const after = await calibrationSample();
    ms.push(sample);
    relative.push(sample / ((before + after) / 2));
    before = after;
  }
  return { ms: summarize(ms), relative: summarize(relative) };
}
