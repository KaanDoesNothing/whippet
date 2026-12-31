import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { CliIo } from "../../src/cli";
import { main } from "../../src/cli";
import { isLocalHost, parseBenchArgs, parseRate, parseTime, type BenchOptions } from "../../src/cli/bench/args";
import { LatencyHistogram } from "../../src/cli/bench/histogram";
import { errorKind, MAX_PATHS, runLoad } from "../../src/cli/bench/load";
import { benchReport, formatBytes, formatMs, formatReport, type BenchReport } from "../../src/cli/bench/report";
import { processTerminal, runBenchCommand, type BenchTerminal } from "../../src/cli/bench/run";

let inFlight = 0;
let maxInFlight = 0;
let total = 0;
let stallArmed = false;
let stallUntil = 0;
const seen: { method: string; header: string | null; body: string }[] = [];

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    total += 1;
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (url.pathname === "/slow") await Bun.sleep(Number(url.searchParams.get("ms") ?? "20"));
      if (url.pathname === "/gate") {
        // The first request after arming stalls the whole server for 200 ms, as a pause would: every request that
        // arrives meanwhile waits until it ends.
        if (stallArmed) {
          stallArmed = false;
          stallUntil = performance.now() + 200;
        }
        const wait = stallUntil - performance.now();
        if (wait > 0) await Bun.sleep(wait);
      }
      if (url.pathname === "/missing") return new Response("no", { status: 404 });
      if (url.pathname === "/boom") return new Response("boom", { status: 500 });
      if (url.pathname === "/moved") return Response.redirect("/", 302);
      if (url.pathname === "/echo") {
        seen.push({ method: request.method, header: request.headers.get("x-test"), body: await request.text() });
      }
      return new Response("x".repeat(1000));
    } finally {
      inFlight -= 1;
    }
  },
});
const base = server.url.href;
const folder = mkdtempSync(join(tmpdir(), "whippet-bench-"));

afterAll(() => {
  void server.stop(true);
  rmSync(folder, { recursive: true, force: true });
});

beforeAll(() => {
  writeFileSync(join(folder, "body.json"), '{"a":1}');
  writeFileSync(join(folder, "paths.txt"), "# pages\n/\n\n/missing\r\n");
  writeFileSync(join(folder, "empty.txt"), "# nothing\n");
});

function options(args: readonly string[]): BenchOptions {
  const parsed = parseBenchArgs([base, "--warmup", "0", ...args], folder);
  if (typeof parsed === "string") throw new Error(parsed);
  return parsed;
}

function capture(): { io: CliIo; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: { cwd: folder, stdout: (text) => out.push(text), stderr: (text) => err.push(text) },
    out,
    err,
  };
}

const quiet: BenchTerminal = { interactive: false, progress: null, confirm: () => Promise.resolve(false) };

describe("parseBenchArgs", () => {
  test("reads every option", () => {
    const parsed = parseBenchArgs(
      [
        base,
        "--duration",
        "2s",
        "--concurrency",
        "4",
        "--warmup",
        "500ms",
        "--method",
        "post",
        "--header",
        "X-Test: a: b",
        "--body-file",
        "body.json",
        "--path",
        "/a",
        "--paths-file",
        "paths.txt",
        "--follow-redirects",
        "--timeout",
        "1.5s",
        "--json",
        "--yes",
        "--max-p50",
        "10ms",
        "--max-p90",
        "20ms",
        "--max-p99",
        "0.2s",
        "--max-avg",
        "1m",
        "--max-errors",
        "0",
        "--min-rps",
        "100.5",
      ],
      folder,
    );
    if (typeof parsed === "string") throw new Error(parsed);
    expect(parsed.duration).toBe(2000);
    expect(parsed.concurrency).toBe(4);
    expect(parsed.warmup).toBe(500);
    expect(parsed.method).toBe("POST");
    expect(parsed.headers).toEqual([["X-Test", "a: b"]]);
    expect(new TextDecoder().decode(parsed.body as Uint8Array)).toBe('{"a":1}');
    expect(parsed.targets.map((url) => url.pathname)).toEqual(["/a", "/", "/missing"]);
    expect(parsed.followRedirects).toBe(true);
    expect(parsed.timeout).toBe(1500);
    expect(parsed.json).toBe(true);
    expect(parsed.yes).toBe(true);
    expect(parsed.thresholds.map((t) => [t.name, t.limit])).toEqual([
      ["p50", 10],
      ["p90", 20],
      ["p99", 200],
      ["avg", 60_000],
      ["errors", 0],
      ["rps", 100.5],
    ]);
  });

  test("has defaults", () => {
    const parsed = parseBenchArgs([base], folder);
    if (typeof parsed === "string") throw new Error(parsed);
    expect(parsed).toMatchObject({ method: "GET", duration: 10_000, concurrency: 10, warmup: 1000, timeout: 10_000 });
    expect(parsed.followRedirects).toBe(false);
    expect(parsed.requests).toBeUndefined();
    expect(parsed.targets.map(String)).toEqual([base]);
  });

  test.each([
    [[], "name the URL to load, such as http://localhost:3000/."],
    [["ftp://x/"], '"ftp://x/" is not an http:// or https:// URL, such as http://localhost:3000/.'],
    [["localhost:3000"], '"localhost:3000" is not an http:// or https:// URL, such as http://localhost:3000/.'],
    [["nope"], '"nope" is not an http:// or https:// URL, such as http://localhost:3000/.'],
    [[base, base], `one URL only: "${base}" is a second one. Use --path for more.`],
    [
      [base, "--path", "file:///etc/passwd"],
      '"file:///etc/passwd" is not an http:// or https:// URL, such as http://localhost:3000/.',
    ],
    [[base, "--path", "http://[x"], '"http://[x" is not a path or URL.'],
    [[base, "--duration"], "--duration needs a value."],
    [[base, "--duration", "0"], "--duration needs a time such as 10s, 500ms or 2m."],
    [[base, "--timeout", "soon"], "--timeout needs a time such as 10s, 500ms or 2m."],
    [[base, "--max-p99", "200"], "--max-p99 needs a time with a unit, such as 200ms or 1.5s."],
    [[base, "--max-errors", "-1"], "--max-errors needs a whole number, such as 0."],
    [[base, "--min-rps", "lots"], "--min-rps needs a number of requests per second."],
    [[base, "--requests", "0"], "--requests needs a whole number above 0."],
    [[base, "--concurrency", "0"], "--concurrency needs a number from 1 to 1000."],
    [[base, "--concurrency", "1001"], "--concurrency needs a number from 1 to 1000."],
    [[base, "--method", "G T"], "--method needs a method name, such as GET or POST."],
    [[base, "--header", "nocolon"], '--header needs "Name: value", not "nocolon".'],
    [[base, "--header", "Bad Name: x"], '--header needs "Name: value", not "Bad Name: x".'],
    [[base, "--method", "POST", "--body", "a", "--body", "b"], "give one --body or --body-file."],
    [[base, "--body-file", "missing.txt"], "--body-file: cannot read missing.txt."],
    [[base, "--paths-file", "missing.txt"], "--paths-file: cannot read missing.txt."],
    [[base, "--paths-file", "empty.txt"], "--paths-file: empty.txt has no paths."],
    [[base, "--body", "x"], "a GET request cannot have a body."],
    [[base, "--duration", "1s", "--requests", "5"], "give --duration or --requests, not both."],
    [[base, "--nope", "1"], "unknown option --nope."],
  ])("%j is a usage error", (args, message) => {
    expect(parseBenchArgs(args, folder)).toBe(message);
  });

  test("parseTime reads units, bare numbers are seconds", () => {
    expect(parseTime("250ms")).toBe(250);
    expect(parseTime("1.5s")).toBe(1500);
    expect(parseTime("2m")).toBe(120_000);
    expect(parseTime("1h")).toBe(3_600_000);
    expect(parseTime("3")).toBe(3000);
    expect(parseTime("3", true)).toBeNull();
    expect(parseTime("-1s")).toBeNull();
  });

  test("isLocalHost knows this machine", () => {
    for (const host of [
      "localhost",
      "LOCALHOST",
      "app.localhost",
      "127.0.0.1",
      "127.1.2.3",
      "[::1]",
      "::1",
      "0.0.0.0",
    ]) {
      expect(isLocalHost(host)).toBe(true);
    }
    for (const host of ["example.com", "10.0.0.1", "192.168.1.2", "localhost.example.com", "128.0.0.1"]) {
      expect(isLocalHost(host)).toBe(false);
    }
  });
});

describe("LatencyHistogram", () => {
  test("is empty without values", () => {
    const histogram = new LatencyHistogram();
    expect(histogram.percentile(99)).toBe(0);
    expect(histogram.mean()).toBe(0);
  });

  test("keeps small values exactly and large ones within 0.1%", () => {
    const histogram = new LatencyHistogram();
    for (let i = 1; i <= 1000; i += 1) histogram.record(i / 1000);
    expect(histogram.percentile(50)).toBeCloseTo(0.5, 6);
    expect(histogram.percentile(100)).toBeCloseTo(1, 6);
    const large = new LatencyHistogram();
    for (let i = 1; i <= 10_000; i += 1) large.record(i);
    expect(large.count).toBe(10_000);
    expect(large.min).toBe(1);
    expect(large.max).toBe(10_000);
    expect(large.mean()).toBeCloseTo(5000.5, 6);
    expect(Math.abs(large.percentile(99) - 9900) / 9900).toBeLessThan(0.001);
    expect(Math.abs(large.percentile(50) - 5000) / 5000).toBeLessThan(0.001);
  });

  test("counts values beyond its range at its ends", () => {
    const histogram = new LatencyHistogram();
    histogram.record(10 * 3_600_000);
    histogram.record(-1);
    // About 71 minutes, the largest bucket; max stays exact.
    expect(Math.round(histogram.percentile(100) / 60_000)).toBe(72);
    expect(histogram.max).toBe(10 * 3_600_000);
    expect(histogram.percentile(1)).toBe(0);
  });
});

describe("runLoad", () => {
  test("never has more requests in flight than connections", async () => {
    maxInFlight = 0;
    const result = await runLoad(options(["--requests", "40", "--concurrency", "4", "--path", "/slow?ms=5"]));
    expect(result.responses).toBe(40);
    expect(maxInFlight).toBe(4);
  });

  test("sends exactly the number of requests asked for, warm-up excluded", async () => {
    const before = total;
    const result = await runLoad({ ...options(["--requests", "25", "--concurrency", "3"]), warmup: 100 });
    expect(result.responses).toBe(25);
    expect(result.latency.count).toBe(25);
    expect(total - before).toBeGreaterThan(25);
    expect(result.bytes).toBe(25 * 1000);
  });

  test("rotates paths and counts statuses", async () => {
    const result = await runLoad(
      options(["--requests", "30", "--path", "/", "--path", "/missing", "--path", "/boom", "--concurrency", "1"]),
    );
    expect([...result.statuses].sort()).toEqual([
      [200, 10],
      [404, 10],
      [500, 10],
    ]);
  });

  test("leaves redirects alone unless asked to follow them", async () => {
    const manual = await runLoad(options(["--requests", "3", "--path", "/moved"]));
    expect([...manual.statuses]).toEqual([[302, 3]]);
    const followed = await runLoad(options(["--requests", "3", "--path", "/moved", "--follow-redirects"]));
    expect([...followed.statuses]).toEqual([[200, 3]]);
  });

  test("sends the method, headers and body", async () => {
    seen.length = 0;
    await runLoad(
      options(["--requests", "2", "--path", "/echo", "--method", "PUT", "--header", "X-Test: yes", "--body", "hi"]),
    );
    expect(seen).toEqual([
      { method: "PUT", header: "yes", body: "hi" },
      { method: "PUT", header: "yes", body: "hi" },
    ]);
  });

  test("counts a request that takes too long as a timeout", async () => {
    const result = await runLoad(options(["--requests", "2", "--path", "/slow?ms=300", "--timeout", "50ms"]));
    expect(result.responses).toBe(0);
    expect([...result.errors]).toEqual([["timeout", 2]]);
  });

  test("counts a refused connection", async () => {
    const closed = Bun.serve({ port: 0, fetch: () => new Response() });
    const url = closed.url.href;
    await closed.stop(true);
    const parsed = parseBenchArgs([url, "--requests", "2", "--warmup", "0"], folder);
    if (typeof parsed === "string") throw new Error(parsed);
    const result = await runLoad(parsed);
    expect(result.failures).toBe(2);
    expect([...result.errors]).toEqual([["connection refused", 2]]);
  });

  test("reports progress once a second", async () => {
    const steps: string[] = [];
    await runLoad({ ...options(["--duration", "1.1s", "--concurrency", "1"]), warmup: 1100 }, (step) =>
      steps.push(step.phase),
    );
    expect(steps).toEqual(["warmup", "measure"]);
  });

  test("errorKind names failures", () => {
    expect(errorKind(new DOMException("x", "TimeoutError"))).toBe("timeout");
    expect(errorKind(Object.assign(new Error("x"), { code: "ConnectionRefused" }))).toBe("connection refused");
    expect(errorKind(new Error("The socket connection was closed unexpectedly"))).toBe("connection closed");
    expect(errorKind(new Error("too many redirects"))).toBe("too many redirects");
    expect(errorKind(new Error("getaddrinfo ENOTFOUND x"))).toBe("host not found");
    expect(errorKind(new Error("unable to verify the first certificate"))).toBe("tls");
    expect(errorKind("weird")).toBe("other");
  });
});

describe("report", () => {
  test("formats times and sizes", () => {
    expect(formatMs(0.25)).toBe("250 µs");
    expect(formatMs(2.5)).toBe("2.50 ms");
    expect(formatMs(25)).toBe("25.0 ms");
    expect(formatMs(2500)).toBe("2.50 s");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(20_400)).toBe("20.4 KB");
    expect(formatBytes(3_100_000)).toBe("3.10 MB");
    expect(formatBytes(4e15)).toBe("4000.0 TB");
  });

  test("an empty run has no rates and fails", () => {
    const report = benchReport(options(["--requests", "1"]), {
      responses: 0,
      failures: 0,
      elapsed: 0,
      bytes: 0,
      latency: new LatencyHistogram(),
      statuses: new Map(),
      errors: new Map(),
      paths: null,
    });
    expect(report.requestsPerSecond).toBe(0);
    expect(report.bytesPerSecond).toBe(0);
    expect(report.passed).toBe(false);
    const { table, problems } = formatReport(report);
    expect(table).toContain("Latency     -");
    expect(table).toContain("Status      none");
    expect(problems).toEqual(["whippet bench: no request got a response."]);
  });
});

describe("whippet bench", () => {
  test("prints a table and passes thresholds", async () => {
    const { io, out, err } = capture();
    const code = await runBenchCommand(
      [base, "--requests", "50", "--warmup", "0", "--max-p99", "5s", "--max-errors", "0", "--min-rps", "1"],
      io,
      quiet,
    );
    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(out[0]).toBe(`whippet bench: GET ${base}, 50 requests with 10 connections after no warm-up.`);
    expect(out[1]).toMatch(/^Latency +\d/m);
    expect(out[1]).toContain("Status      200: 50");
    expect(out[1]).toContain("Failures    none");
    expect(out[2]).toMatch(/^whippet bench: [\d,.]+ requests per second, p99 .+, 0 errors\.$/);
  });

  test("fails thresholds with exit code 1", async () => {
    const { io, err } = capture();
    const code = await runBenchCommand(
      [
        base,
        "--requests",
        "4",
        "--warmup",
        "0",
        "--path",
        "/slow?ms=30",
        "--path",
        "/missing",
        "--max-p90",
        "1ms",
        "--max-errors",
        "1",
        "--min-rps",
        "1000000",
      ],
      io,
      quiet,
    );
    expect(code).toBe(1);
    expect(err[0]).toMatch(/^whippet bench: p90 .+ is above --max-p90 1\.00 ms\.$/);
    expect(err[1]).toBe("whippet bench: 2 errors is above --max-errors 1.");
    expect(err[2]).toMatch(/^whippet bench: [\d,.]+ requests per second is below --min-rps 1,000,000\.$/);
  });

  test("prints JSON for CI", async () => {
    const { io, out } = capture();
    const code = await runBenchCommand(
      [base, "--requests", "12", "--warmup", "0", "--path", "/", "--path", "/missing", "--json", "--max-p99", "10s"],
      io,
      quiet,
    );
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    const report = JSON.parse(out[0] ?? "") as BenchReport;
    expect(Object.keys(report)).toEqual([
      "url",
      "method",
      "concurrency",
      "rate",
      "warmup",
      "elapsed",
      "requests",
      "responses",
      "errors",
      "requestsPerSecond",
      "bytes",
      "bytesPerSecond",
      "latency",
      "serviceTime",
      "status",
      "failures",
      "paths",
      "coordinatedOmissionCorrected",
      "thresholds",
      "passed",
    ]);
    expect(report.url).toBe(new URL(base).origin);
    expect(report.requests).toBe(12);
    expect(report.errors).toBe(6);
    expect(report.status).toEqual({ "200": 6, "404": 6 });
    expect(report.failures).toEqual({});
    expect(Object.keys(report.latency)).toEqual(["min", "avg", "p50", "p90", "p99", "max"]);
    expect(report.latency.min).toBeLessThanOrEqual(report.latency.p50);
    expect(report.latency.p99).toBeLessThanOrEqual(report.latency.max);
    expect(report.thresholds).toEqual([
      { name: "p99", flag: "--max-p99", limit: 10_000, actual: report.latency.p99, passed: true },
    ]);
    expect(report.coordinatedOmissionCorrected).toBe(false);
    expect(report.rate).toBeNull();
    expect(report.serviceTime).toBeNull();
    expect(report.paths?.map((path) => [new URL(path.url).pathname, path.requests, path.errors])).toEqual([
      ["/", 6, 0],
      ["/missing", 6, 6],
    ]);
    expect(report.passed).toBe(true);
  });

  test("an unreachable server fails with 1", async () => {
    const closed = Bun.serve({ port: 0, fetch: () => new Response() });
    const url = closed.url.href;
    await closed.stop(true);
    const { io, out, err } = capture();
    const code = await runBenchCommand([url, "--requests", "3", "--warmup", "0"], io, quiet);
    expect(code).toBe(1);
    expect(out[1]).toContain("Failures    connection refused: 3");
    expect(out[2]).toBe("whippet bench: 0 requests per second, p99 -, 3 errors.");
    expect(err).toEqual(["whippet bench: no request got a response."]);
  });

  test("refuses another machine without --yes in a script", async () => {
    const { io, err } = capture();
    const code = await runBenchCommand(["https://example.com/"], io, quiet);
    expect(code).toBe(2);
    expect(err).toEqual([
      "whippet bench: example.com is not this machine: load only servers you run or may test.",
      "whippet bench: add --yes to load example.com from a script.",
    ]);
  });

  test("asks before loading another machine", async () => {
    const questions: string[] = [];
    const { io, err } = capture();
    const no: BenchTerminal = {
      interactive: true,
      progress: null,
      confirm: (question) => {
        questions.push(question);
        return Promise.resolve(false);
      },
    };
    expect(await runBenchCommand(["https://example.com/"], io, no)).toBe(1);
    expect(questions).toEqual(["Send load to example.com?"]);
    expect(err[1]).toBe("whippet bench: stopped, nothing was sent.");
  });

  test("goes ahead with --yes, never retrying", async () => {
    const { io, err } = capture();
    const code = await runBenchCommand(
      ["http://whippet-bench.invalid/", "--yes", "--requests", "2", "--warmup", "0", "--concurrency", "1", "--json"],
      io,
      quiet,
    );
    expect(code).toBe(1);
    expect(err[0]).toContain("whippet-bench.invalid is not this machine");
  });

  test("warns about connections Bun cannot keep alive and shows progress", async () => {
    const lines: string[] = [];
    const { io, err } = capture();
    const code = await runBenchCommand([base, "--duration", "1.1s", "--warmup", "0", "--concurrency", "65"], io, {
      ...quiet,
      progress: (line) => lines.push(line),
    });
    expect(code).toBe(0);
    expect(err[0]).toStartWith("whippet bench: above 64 connections Bun keeps only some of them alive");
    expect(lines[0]).toMatch(/^whippet bench: 1 s, [\d,]+ requests$/);
    expect(lines.at(-1)).toBe("");
  });

  test("progress shows warm-up and failures", async () => {
    const lines: string[] = [];
    const { io } = capture();
    await runBenchCommand(
      [
        base,
        "--duration",
        "1.1s",
        "--warmup",
        "1.1s",
        "--concurrency",
        "1",
        "--path",
        "/slow?ms=200",
        "--timeout",
        "100ms",
      ],
      io,
      { ...quiet, progress: (line) => lines.push(line) },
    );
    expect(lines[0]).toBe("whippet bench: warming up, 1 s");
    expect(lines[1]).toMatch(/^whippet bench: 1 s, \d+ requests, \d+ failed$/);
  });

  test("usage errors exit with 2 and help with 0", async () => {
    const { io, out, err } = capture();
    expect(await main(["bench", "--concurrency", "x"], io)).toBe(2);
    expect(err[0]).toStartWith(
      "whippet bench: --concurrency needs a number from 1 to 1000.\n\nUsage: whippet bench <url>",
    );
    expect(await main(["bench", "--help"], io)).toBe(0);
    expect(out[0]).toStartWith("Usage: whippet bench <url> [options]");
  });

  test("the process terminal asks on stdin and draws progress on stderr", async () => {
    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    const stdout = Object.assign(new PassThrough(), { isTTY: true });
    const written: string[] = [];
    const stderr = Object.assign(new PassThrough(), { isTTY: true });
    stderr.on("data", (chunk: Buffer) => written.push(chunk.toString()));
    const terminal = processTerminal({ stdin, stdout, stderr });
    expect(terminal.interactive).toBe(true);
    terminal.progress?.("hello");
    await Bun.sleep(0);
    expect(written).toEqual(["\r\x1b[2Khello"]);
    const answer = terminal.confirm("Go?");
    stdin.write("y\n");
    expect(await answer).toBe(true);
    const piped = processTerminal({ stdin: new PassThrough(), stdout, stderr: new PassThrough() });
    expect(piped.interactive).toBe(false);
    expect(piped.progress).toBeNull();
  });
});

describe("--rate", () => {
  test("parses rates per second and per minute", () => {
    expect(parseRate("500")).toBe(500);
    expect(parseRate("500/s")).toBe(500);
    expect(parseRate("2.5/s")).toBe(2.5);
    expect(parseRate("30/m")).toBe(0.5);
    for (const bad of ["0", "0/s", "-1", "5/h", "fast", "100001", "1e3"]) expect(parseRate(bad)).toBeNull();
    expect(options(["--rate", "250/s"]).rate).toBe(250);
    expect(options([]).rate).toBeUndefined();
    expect(parseBenchArgs([base, "--rate", "lots"], folder)).toBe(
      "--rate needs requests per second from above 0 to 100,000, such as 500/s or 30/m.",
    );
  });

  test("sends at the rate asked for", async () => {
    const result = await runLoad(options(["--rate", "200/s", "--duration", "1s"]));
    expect(result.responses).toBe(200);
    expect(result.rate?.notSent).toBe(0);
    expect(result.rate?.late).toBe(0);
    expect(Math.abs((result.rate?.achieved ?? 0) - 200)).toBeLessThan(20);
    // The last request is due at 995 ms; the run ends with its response.
    expect(result.elapsed).toBeGreaterThan(990);
    expect(result.elapsed).toBeLessThan(1200);
    expect(result.rate?.serviceTime.count).toBe(200);
  });

  test("a stall counts for every request due during it, unlike the closed loop", async () => {
    stallArmed = true;
    const closed = await runLoad(options(["--requests", "100", "--concurrency", "1", "--path", "/gate"]));
    // One request took the 200 ms stall; the others never waited for it.
    expect(closed.latency.max).toBeGreaterThan(190);
    expect(closed.latency.percentile(90)).toBeLessThan(50);

    stallArmed = true;
    const open = await runLoad(
      options(["--rate", "200/s", "--requests", "100", "--concurrency", "1", "--path", "/gate"]),
    );
    expect(open.responses).toBe(100);
    // About 40 requests were due during the stall; each waited for the one connection and counts the wait.
    expect(open.rate?.late).toBeGreaterThan(30);
    expect(open.latency.percentile(90)).toBeGreaterThan(100);
    expect(open.latency.max).toBeGreaterThan(190);
    // Service time starts at the send, so only the request that met the stall is slow.
    expect(open.rate?.serviceTime.percentile(90)).toBeLessThan(50);
    expect(open.rate?.serviceTime.max).toBeGreaterThan(190);

    stallArmed = true;
    const wide = await runLoad(
      options(["--rate", "200/s", "--requests", "100", "--concurrency", "100", "--path", "/gate"]),
    );
    // With connections to spare every request goes out on time and meets the stall at the server.
    expect(wide.rate?.late).toBe(0);
    expect(wide.latency.percentile(90)).toBeGreaterThan(100);
    expect(wide.rate?.serviceTime.percentile(90)).toBeGreaterThan(100);
  });

  test("counts requests not sent before the end as failures", async () => {
    const result = await runLoad(
      options(["--rate", "100/s", "--duration", "500ms", "--concurrency", "1", "--path", "/slow?ms=300"]),
    );
    // 50 were due: the first at 0 ms, the second sent late at about 300 ms, the rest still waiting at 500 ms.
    expect(result.responses).toBe(2);
    expect(result.rate?.notSent).toBe(48);
    expect(result.rate?.late).toBe(1);
    expect(result.failures).toBe(48);
    expect([...result.errors]).toEqual([["not sent", 48]]);
    expect(result.rate?.achieved).toBeLessThan(10);
  });

  test("warms up on the same schedule without counting it", async () => {
    const before = total;
    const result = await runLoad({ ...options(["--rate", "100/s", "--requests", "10"]), warmup: 100 });
    expect(result.responses).toBe(10);
    expect(total - before).toBe(20);
  });

  test("thresholds use the corrected latency, and the table shows both", async () => {
    stallArmed = true;
    const { io, out, err } = capture();
    const code = await runBenchCommand(
      [
        base,
        "--rate",
        "200/s",
        "--requests",
        "100",
        "--concurrency",
        "1",
        "--warmup",
        "0",
        "--path",
        "/gate",
        "--max-p90",
        "100ms",
      ],
      io,
      quiet,
    );
    expect(code).toBe(1);
    expect(out[0]).toBe(
      `whippet bench: GET ${base}gate, 100 requests at 200 requests per second, at most 1 in flight after no warm-up.`,
    );
    expect(out[1]).toMatch(/^Latency +\d/m);
    expect(out[1]).toMatch(/^Service +\d/m);
    expect(out[1]).toMatch(/^Rate {8}target 200\/s, sent [\d.,]+\/s, \d+ late, 0 not sent$/m);
    expect(out[2]).toMatch(/^whippet bench: [\d,]+ requests per second \(target 200\/s\), p99 .+, 0 errors\.$/);
    expect(err[0]).toMatch(
      /^whippet bench: \d+ requests waited for a free connection with 1 in flight, and their latency counts the wait: raise --concurrency to hold the rate\.$/,
    );
    expect(err[1]).toMatch(/^whippet bench: p90 .+ is above --max-p90 100.0 ms\.$/);
  });

  test("prints the schedule in JSON", async () => {
    const { io, out, err } = capture();
    const code = await runBenchCommand(
      [
        base,
        "--rate",
        "100/s",
        "--duration",
        "300ms",
        "--concurrency",
        "1",
        "--warmup",
        "0",
        "--path",
        "/slow?ms=200",
        "--path",
        "/",
        "--json",
      ],
      io,
      quiet,
    );
    expect(code).toBe(0);
    const report = JSON.parse(out[0] ?? "") as BenchReport;
    expect(report.coordinatedOmissionCorrected).toBe(true);
    expect(report.rate).toMatchObject({ target: 100, late: 2, notSent: 27 });
    expect(Object.keys(report.rate ?? {})).toEqual(["target", "achieved", "late", "notSent"]);
    expect(Object.keys(report.serviceTime ?? {})).toEqual(["min", "avg", "p50", "p90", "p99", "max"]);
    expect(report.requests).toBe(30);
    expect(report.errors).toBe(27);
    expect(report.failures).toEqual({ "not sent": 27 });
    expect(report.paths?.map((path) => [path.url, path.requests, path.errors])).toEqual([
      [`${base}slow?ms=200`, 15, 13],
      [base, 15, 14],
    ]);
    expect(Object.keys(report.paths?.[0] ?? {})).toEqual(["url", "requests", "errors", "p50", "p99"]);
    expect(err).toEqual([
      "whippet bench: 2 requests waited for a free connection with 1 in flight, and their latency counts the wait: raise --concurrency to hold the rate.",
      "whippet bench: 27 requests were due but not sent before the end, and count as errors.",
    ]);
  });
});

describe("per-path results", () => {
  test("splits requests, errors and latency by URL", async () => {
    const result = await runLoad(
      options(["--requests", "30", "--concurrency", "1", "--path", "/slow?ms=30", "--path", "/missing", "--path", "/"]),
    );
    const rows = [...(result.paths ?? [])].map(([href, path]) => [new URL(href).pathname, path.requests, path.errors]);
    expect(rows).toEqual([
      ["/slow", 10, 0],
      ["/missing", 10, 10],
      ["/", 10, 0],
    ]);
    const slow = result.paths?.get(`${base}slow?ms=30`)?.latency.percentile(50) ?? 0;
    const fast = result.paths?.get(base)?.latency.percentile(50) ?? 0;
    expect(slow).toBeGreaterThan(25);
    expect(fast).toBeLessThan(25);
  });

  test("one URL, the same URL twice or too many URLs have no breakdown", async () => {
    expect((await runLoad(options(["--requests", "2"]))).paths).toBeNull();
    expect((await runLoad(options(["--requests", "2", "--path", "/", "--path", "/"]))).paths).toBeNull();
    const many = Array.from({ length: MAX_PATHS + 1 }, (_, i) => ["--path", `/?page=${String(i)}`]).flat();
    expect((await runLoad(options(["--requests", "2", ...many]))).paths).toBeNull();
  });

  test("a table under the main one, paths on the same origin written short", async () => {
    const other = Bun.serve({ port: 0, fetch: () => new Response("other") });
    try {
      const { io, out } = capture();
      const code = await runBenchCommand(
        [
          base,
          "--requests",
          "6",
          "--concurrency",
          "1",
          "--warmup",
          "0",
          "--path",
          "/",
          "--path",
          "/missing?x=1",
          "--path",
          other.url.href,
        ],
        io,
        quiet,
      );
      expect(code).toBe(0);
      const lines = (out[1] ?? "").split("\n");
      const start = lines.indexOf("");
      expect(lines[start + 1]).toMatch(/^Path +Requests +Errors +p50 +p99$/);
      expect(lines[start + 2]).toMatch(/^\/ +2 +0 +\S+ \S+ +\S+ \S+$/);
      expect(lines[start + 3]).toMatch(/^\/missing\?x=1 +2 +2 +\S+ \S+ +\S+ \S+$/);
      expect(lines[start + 4]).toStartWith(`${other.url.href} `);
    } finally {
      await other.stop(true);
    }
  });

  test("a URL that never answered shows no latency", () => {
    const latency = new LatencyHistogram();
    latency.record(2);
    const report = benchReport(options(["--requests", "1", "--path", "/a", "--path", "/b"]), {
      responses: 1,
      failures: 1,
      elapsed: 10,
      bytes: 0,
      latency,
      statuses: new Map([[200, 1]]),
      errors: new Map([["timeout", 1]]),
      paths: new Map([
        [`${base}a`, { requests: 1, errors: 0, latency }],
        [`${base}b`, { requests: 1, errors: 1, latency: new LatencyHistogram() }],
      ]),
    });
    expect(formatReport(report).table).toMatch(/^\/b +1 +1 +- +-$/m);
  });
});
