/**
 * Telemetry in the plugin (decisions 0723 to 0728), exported over OTLP/HTTP JSON to a fake collector: request spans
 * named by route with the incoming parent, the request id as trace id, middleware, loads and render as children,
 * server routes, outgoing and in-process fetches with `traceparent`, status codes, redaction, `ctx.log` fields and
 * the Prometheus endpoint.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { configureLogging, type LogRecord } from "../../src/log/index";
import { flushTelemetry, stopTelemetry } from "../../src/telemetry/runtime";
import { resetMetrics } from "../../src/telemetry/metrics";

const SECRET = "x".repeat(32);
const TOKEN = "metrics-token-0123456789";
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
  readonly attributes: readonly { readonly key: string; readonly value: Record<string, unknown> }[];
  readonly status: { readonly code: number };
}

const bodies: unknown[] = [];
const logBodies: unknown[] = [];
const echoed: string[] = [];
const collector = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/echo") {
      echoed.push(request.headers.get("traceparent") ?? "");
      return new Response(request.headers.get("traceparent") ?? "none");
    }
    if (path === "/v1/logs") logBodies.push(await request.json());
    else if (path === "/v1/traces") bodies.push(await request.json());
    else await request.arrayBuffer();
    return Response.json({});
  },
});
file("public/robots-free.txt", "plain file\n");
file("public/landing.html", "<!doctype html><p>prerendered</p>\n");

file(
  "app/pages/_layout.whip",
  `html
  head
    @whippetHead
  body
    @children
`,
);
file(
  "app/pages/users/[id].whip",
  `@route
  params: t.Object({ id: t.Integer() })
  load greeting = "hello"

p user {params.id} {greeting}
`,
);
file(
  "app/pages/fetching.whip",
  `@client
  fetch posts: { id: number }[] = "/api/posts"

@if posts.data
  p {posts.data.length} posts
`,
);
file("app/api/posts.ts", `export const GET = () => [{ id: 1 }];\n`);
file(
  "app/api/logged.ts",
  `export const GET = ({ ctx }: { ctx: { log: { info(message: string): void } } }) => {
  ctx.log.info("inside");
  return "ok";
};
`,
);
file(
  "app/api/outgoing.ts",
  `export const GET = async () => (await fetch(process.env.WHIPPET_TEST_ECHO ?? "")).text();\n`,
);
file(
  "app/api/boom.ts",
  `export const GET = () => {
  throw new Error("boom");
};
`,
);
file(
  "app/middleware/01-mark.ts",
  `export default ({ headers }: { headers: Headers }) => {
  headers.set("x-mark", "1");
};
`,
);

const records: LogRecord[] = [];
let app: Elysia;

beforeAll(() => {
  process.env.WHIPPET_TEST_ECHO = `${collector.url.origin}/echo?token=query-secret`;
  resetMetrics();
  app = new Elysia().use(
    whippet({
      secret: SECRET,
      context: emptyContext,
      identity: () => "guest",
      production: false,
      root,
      pages: "app/pages",
      api: "app/api",
      middleware: "app/middleware",
      public: "public",
      health: true,
      logging: { channels: { memory: { driver: "custom", write: (record) => void records.push(record) } } },
      telemetry: {
        serviceName: "plugin-test",
        endpoint: collector.url.origin,
        metrics: { endpoint: true, token: TOKEN },
      },
    }),
  ) as unknown as Elysia; // The plugin's typed decorations are not needed by these requests.
});

afterAll(async () => {
  await stopTelemetry();
  configureLogging(null);
  resetMetrics();
  void collector.stop(true);
  rmSync(root, { recursive: true, force: true });
});

const request = async (path: string, headers: Record<string, string> = {}): Promise<Response> => {
  const response = await app.handle(new Request(`http://localhost${path}`, { headers }));
  await response.text();
  return response;
};

async function spans(): Promise<OtlpSpan[]> {
  // The request span ends after the response; give Elysia's after-response hook a moment.
  await Bun.sleep(30);
  await flushTelemetry();
  const out: OtlpSpan[] = [];
  for (const body of bodies.splice(0)) {
    const list: unknown = Reflect.get(body as object, "resourceSpans");
    // The fake collector receives the exporter's own JSON, shaped by encodeSpans.
    for (const resource of list as { scopeSpans: { spans: OtlpSpan[] }[] }[]) {
      for (const scope of resource.scopeSpans) out.push(...scope.spans);
    }
  }
  return out;
}

interface OtlpLog {
  readonly body: { readonly stringValue: string };
  readonly attributes: readonly { readonly key: string; readonly value: Record<string, unknown> }[];
}

const attr = (span: OtlpSpan | undefined, key: string): unknown => {
  const value = span?.attributes.find((entry) => entry.key === key)?.value;
  return value === undefined ? undefined : Object.values(value)[0];
};

describe("request spans", () => {
  test("a page: named by its route, child of the incoming traceparent, with middleware, load and render", async () => {
    const parent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
    const response = await request("/users/7?token=query-secret&page=2", {
      traceparent: parent,
      tracestate: "vendor=1",
      cookie: "session=cookie-secret",
      authorization: "Bearer header-secret",
    });
    expect(response.status).toBe(200);
    const all = await spans();
    const server = all.find((span) => span.kind === 2);
    expect(server?.name).toBe("GET /users/:id");
    expect(server?.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
    expect(server?.parentSpanId).toBe("00f067aa0ba902b7");
    expect(attr(server, "http.route")).toBe("/users/:id");
    expect(attr(server, "http.response.status_code")).toBe("200");
    expect(attr(server, "url.query")).toBe("token=[redacted]&page=2");
    expect(attr(server, "whippet.request_id")).toMatch(/^[0-9a-f-]{36}$/);
    const children = all.filter((span) => span.parentSpanId === server?.spanId).map((span) => span.name);
    for (const name of ["middleware", "load", "render"]) expect(children).toContain(name);
    const text = JSON.stringify(all);
    expect(text).not.toContain("cookie-secret");
    expect(text).not.toContain("header-secret");
    expect(text).not.toContain("query-secret");
  });

  test("without a parent the trace id is the request id; ctx.log records carry it", async () => {
    records.length = 0;
    await request("/api/logged");
    const all = await spans();
    const server = all.find((span) => span.kind === 2);
    expect(server?.name).toBe("GET /api/logged");
    const record = records.find((entry) => entry.message === "inside");
    expect(record?.requestId?.replaceAll("-", "")).toBe(server?.traceId ?? "missing");
    expect(record?.fields).toMatchObject({ traceId: server?.traceId, spanId: server?.spanId });
    expect(all.find((span) => span.name === "handler")?.parentSpanId).toBe(server?.spanId ?? "missing");
    // The same record as an OTLP log record (decision 0761), in the request's trace.
    const exported = (logBodies.splice(0) as { resourceLogs: { scopeLogs: { logRecords: OtlpLog[] }[] }[] }[])
      .flatMap((body) =>
        body.resourceLogs.flatMap((resource) => resource.scopeLogs.flatMap((scope) => scope.logRecords)),
      )
      .find((entry) => entry.body.stringValue === "inside");
    expect(exported).toMatchObject({
      severityNumber: 9,
      severityText: "INFO",
      traceId: server?.traceId,
      spanId: server?.spanId,
      flags: 1,
    });
    expect(exported?.attributes).toContainEqual({
      key: "whippet.request_id",
      value: { stringValue: record?.requestId },
    });
  });

  test("answered before routing: public files, prerendered pages and health checks (decision 0762)", async () => {
    expect((await request("/robots-free.txt")).status).toBe(200);
    expect((await request("/landing.html")).status).toBe(200);
    expect((await request("/_whippet/health")).status).toBe(200);
    const all = await spans();
    const file = all.find((span) => span.name === "GET static");
    expect(file?.kind).toBe(2);
    expect(attr(file, "url.path")).toBe("/robots-free.txt");
    expect(attr(file, "http.response.status_code")).toBe("200");
    expect(attr(file, "whippet.answered_by")).toBe("static");
    expect(all.find((span) => span.name === "GET prerendered")).toBeDefined();
    // Health probes are counted but not traced.
    expect(all.some((span) => attr(span, "url.path") === "/_whippet/health")).toBe(false);
    const text = await (
      await app.handle(
        new Request("http://localhost/_whippet/metrics", { headers: { authorization: `Bearer ${TOKEN}` } }),
      )
    ).text();
    for (const by of ["static", "prerendered", "health"]) {
      expect(text).toContain(
        `http_server_request_duration_seconds_count{http_request_method="GET",http_response_status_code="200",whippet_answered_by="${by}"} `,
      );
    }
  });

  test("outgoing fetch: a client span, traceparent sent, query secrets hidden", async () => {
    echoed.length = 0;
    await request("/api/outgoing");
    const all = await spans();
    const server = all.find((span) => span.kind === 2);
    const client = all.find((span) => span.kind === 3);
    expect(client?.name).toBe("GET");
    expect(client?.traceId).toBe(server?.traceId ?? "missing");
    expect(String(attr(client, "url.full"))).toEndWith("/echo?token=[redacted]");
    expect(echoed[0]).toBe(`00-${client?.traceId ?? ""}-${client?.spanId ?? ""}-01`);
  });

  test("a fetch line answered in process: client span, then the inner request as its child", async () => {
    const response = await request("/fetching");
    expect(response.status).toBe(200);
    const all = await spans();
    const page = all.find((span) => span.name === "GET /fetching");
    const client = all.find((span) => span.kind === 3);
    const inner = all.find((span) => span.name === "GET /api/posts");
    expect(client?.traceId).toBe(page?.traceId ?? "missing");
    expect(inner?.parentSpanId).toBe(client?.spanId ?? "missing");
    expect(inner?.traceId).toBe(page?.traceId ?? "missing");
  });

  test("errors and unknown routes: status codes, error status only for 5xx", async () => {
    expect((await request("/api/boom")).status).toBe(500);
    expect((await request("/nowhere")).status).toBe(404);
    const all = await spans();
    const boom = all.find((span) => span.name === "GET /api/boom");
    expect(attr(boom, "http.response.status_code")).toBe("500");
    expect(boom?.status.code).toBe(2);
    expect(attr(boom, "error.type")).toBe("500");
    const missing = all.find((span) => span.kind === 2 && attr(span, "url.path") === "/nowhere");
    expect(missing?.name).toBe("GET");
    expect(attr(missing, "http.response.status_code")).toBe("404");
    expect(missing?.status.code).toBe(0);
  });
});

describe("metrics endpoint", () => {
  test("Prometheus text with request durations by route and status, behind the token", async () => {
    await request("/users/1");
    await Bun.sleep(30);
    expect((await app.handle(new Request("http://localhost/_whippet/metrics"))).status).toBe(401);
    const response = await app.handle(
      new Request("http://localhost/_whippet/metrics", { headers: { authorization: `Bearer ${TOKEN}` } }),
    );
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain("# TYPE http_server_request_duration_seconds histogram");
    expect(text).toMatch(
      /http_server_request_duration_seconds_count\{http_request_method="GET",http_response_status_code="200",http_route="\/users\/:id"\} \d+/,
    );
    expect(text).toContain('http_server_active_requests{http_request_method="GET"} 0');
    expect(text).toContain("whippet_jobs_queue_depth");
    expect(text).toContain("whippet_live_connections 0");
  });
});
