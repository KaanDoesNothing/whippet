/**
 * `telemetry.otelApi` through the plugin (decision 0830): a server route that traces with `@opentelemetry/api`
 * exports its spans over OTLP in the request's trace, under the library's own scope; with the option off the
 * package is never imported.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { trace } from "@opentelemetry/api";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { telemetryConfig } from "../../src/telemetry/config";
import { registeredGlobals } from "../../src/telemetry/otel-register";
import { flushTelemetry, startTelemetry, stopTelemetry } from "../../src/telemetry/runtime";
import { collectMetrics, resetMetrics } from "../../src/telemetry/metrics";
import { prometheusText } from "../../src/telemetry/prometheus";

const root = mkdtempSync(join(import.meta.dir, ".project-"));
const emptyContext = (): Context => Object.create(null) as Context;

function file(path: string, text: string): void {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
}

interface OtlpSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly kind: number;
  readonly events: readonly { readonly name: string }[];
}
interface OtlpScopeSpans {
  readonly scope: { readonly name: string; readonly version?: string };
  readonly spans: readonly OtlpSpan[];
}

const bodies: unknown[] = [];
const collector = Bun.serve({
  port: 0,
  async fetch(request) {
    // What a downstream service received as baggage (decision 0857).
    if (new URL(request.url).pathname === "/echo") return new Response(request.headers.get("baggage") ?? "none");
    if (new URL(request.url).pathname === "/v1/traces") bodies.push(await request.json());
    else await request.arrayBuffer();
    return Response.json({});
  },
});

// A library's meter, taken when the request runs (the API has no proxy meter provider), and the request's baggage
// read and passed on by `fetch` (decisions 0855 and 0857).
file(
  "app/api/metered.ts",
  `import { metrics, propagation } from "@opentelemetry/api";
export const GET = async () => {
  metrics.getMeter("shop-lib", "2.0.0").createCounter("carts.priced", { unit: "{cart}" }).add(1, { "app.plan": "pro" });
  const tenant = propagation.getActiveBaggage()?.getEntry("tenant")?.value ?? "none";
  const downstream = await fetch(${JSON.stringify(`${collector.url.origin}/echo`)});
  return tenant + " " + (await downstream.text());
};
`,
);

// The tracer is taken when the module loads, before the bridge registers: the API's proxy tracer must follow.
file(
  "app/api/priced.ts",
  `import { SpanStatusCode, trace } from "@opentelemetry/api";
const tracer = trace.getTracer("shop-lib", "2.0.0");
export const GET = () =>
  tracer.startActiveSpan("price cart", async (span) => {
    const lookup = tracer.startSpan("lookup", { kind: 2 });
    lookup.recordException(new Error("cache miss"));
    lookup.end();
    span.setStatus({ code: SpanStatusCode.OK });
    span.end();
    return "ok";
  });
`,
);

let app: Elysia;

beforeAll(() => {
  resetMetrics();
  app = new Elysia().use(
    whippet({
      secret: "x".repeat(32),
      context: emptyContext,
      identity: () => "guest",
      production: false,
      root,
      api: "app/api",
      telemetry: { serviceName: "otel-api-test", endpoint: collector.url.origin, metrics: false, otelApi: true },
    }),
  ) as unknown as Elysia; // The plugin's typed decorations are not needed by these requests.
});

afterAll(async () => {
  await stopTelemetry();
  resetMetrics();
  void collector.stop(true);
  rmSync(root, { recursive: true, force: true });
});

async function exported(): Promise<OtlpScopeSpans[]> {
  // The request span ends after the response; give Elysia's after-response hook a moment.
  await Bun.sleep(30);
  await flushTelemetry();
  const out: OtlpScopeSpans[] = [];
  for (const body of bodies.splice(0)) {
    // The fake collector receives the exporter's own JSON, shaped by encodeSpans.
    const list = Reflect.get(body as object, "resourceSpans") as { scopeSpans: OtlpScopeSpans[] }[];
    for (const resource of list) out.push(...resource.scopeSpans);
  }
  return out;
}

describe("telemetry.otelApi", () => {
  test("API spans of a server route are exported in the request's trace, under the library's scope", async () => {
    await flushTelemetry();
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const response = await app.handle(
      new Request("http://localhost/api/priced", {
        headers: { traceparent: `00-${traceId}-00f067aa0ba902b7-01` },
      }),
    );
    expect(await response.json()).toBe("ok");
    const scopes = await exported();
    const library = scopes.find((scope) => scope.scope.name === "shop-lib");
    expect(library?.scope).toEqual({ name: "shop-lib", version: "2.0.0" });
    const whippetSpans = scopes.filter((scope) => scope.scope.name === "whippet-lang").flatMap((scope) => scope.spans);
    const all = scopes.flatMap((scope) => scope.spans);
    const server = whippetSpans.find((span) => span.kind === 2);
    const priced = library?.spans.find((span) => span.name === "price cart");
    const lookup = library?.spans.find((span) => span.name === "lookup");
    expect(server?.traceId).toBe(traceId);
    expect(priced?.traceId).toBe(traceId);
    expect(lookup?.parentSpanId).toBe(priced?.spanId ?? "");
    expect(lookup?.kind).toBe(3);
    expect(lookup?.events.map((event) => event.name)).toEqual(["exception"]);
    // The API span hangs under the request: walk its parents up to the server span.
    let at = priced;
    const seen = new Set<string>();
    while (at !== undefined && at.spanId !== server?.spanId && !seen.has(at.spanId)) {
      seen.add(at.spanId);
      at = all.find((span) => span.spanId === at?.parentSpanId);
    }
    expect(at?.spanId).toBe(server?.spanId ?? "");
  });

  test("a server route's API metrics reach Prometheus, and the request's baggage goes on to fetch", async () => {
    const response = await app.handle(
      new Request("http://localhost/api/metered", { headers: { baggage: "tenant=acme%20corp,user.id=42" } }),
    );
    expect(await response.json()).toBe("acme corp tenant=acme%20corp,user.id=42");
    const text = prometheusText([{ labels: {}, metrics: await collectMetrics() }]);
    expect(text).toContain(
      'carts_priced_total{app_plan="pro",otel_scope_name="shop-lib",otel_scope_version="2.0.0"} 1',
    );
    // Baggage is never copied into span attributes.
    const spans = (await exported()).flatMap((scope) => scope.spans);
    expect(JSON.stringify(spans)).not.toContain("acme");
  });

  test("with the option off, @opentelemetry/api is never imported", async () => {
    const runtime = join(import.meta.dir, "../../src/telemetry/runtime.ts").replaceAll("\\", "/");
    const config = join(import.meta.dir, "../../src/telemetry/config.ts").replaceAll("\\", "/");
    const tracer = join(import.meta.dir, "../../src/telemetry/tracer.ts").replaceAll("\\", "/");
    const script = `
      const { startTelemetry, stopTelemetry, flushTelemetry } = await import(${JSON.stringify(runtime)});
      const { telemetryConfig } = await import(${JSON.stringify(config)});
      const { withSpan } = await import(${JSON.stringify(tracer)});
      const on = process.argv.includes("on");
      startTelemetry(telemetryConfig({ exporter: false, metrics: false, otelApi: on }, {}), { warn() {}, info() {} });
      await withSpan("work", {}, () => undefined);
      await flushTelemetry();
      const loaded = Object.keys(require.cache).filter((key) => key.includes("@opentelemetry")).length;
      const registered = globalThis[Symbol.for("opentelemetry.js.api.1")]?.metrics !== undefined;
      await stopTelemetry();
      console.log(JSON.stringify({ loaded, registered }));
    `;
    const run = async (mode: string): Promise<{ loaded: number; registered: boolean }> => {
      const child = Bun.spawn([process.execPath, "--eval", script, mode], { cwd: import.meta.dir, stdout: "pipe" });
      const text = await new Response(child.stdout).text();
      await child.exited;
      return JSON.parse(text.trim().split("\n").at(-1) ?? "{}") as { loaded: number; registered: boolean }; // The script's own output.
    };
    expect(await run("off")).toEqual({ loaded: 0, registered: false });
    const on = await run("on");
    expect(on.loaded).toBeGreaterThan(0);
    expect(on.registered).toBe(true);
  });

  test("a restarted setup (a reloaded plugin) takes the bridge over without a warning; stopping unregisters it", async () => {
    const warnings: string[] = [];
    const options = { warn: (message: string) => void warnings.push(message), info: () => undefined };
    const config = telemetryConfig({ exporter: false, metrics: false, otelApi: true }, {});
    startTelemetry(config, options);
    await flushTelemetry();
    // A tracer a library took before the restart still records after it.
    const kept = trace.getTracer("kept");
    startTelemetry(config, options);
    await flushTelemetry();
    expect(warnings).toEqual([]);
    expect(registeredGlobals()).toEqual(["trace", "context", "propagation", "metrics", "logs"]);
    const span = kept.startSpan("after restart");
    expect(span.isRecording()).toBe(true);
    span.end();
    await stopTelemetry();
    expect(registeredGlobals()).toEqual([]);
  });
});
