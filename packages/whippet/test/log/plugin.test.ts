/**
 * Logging in the plugin (decision 0584): `ctx.log` carries the request id, and a server error is logged under the
 * same id that the error page shows.
 */
import { afterEach, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { configureLogging, type LogRecord } from "../../src/log/index";

const SECRET = "test-secret-".padEnd(64, "0");
const emptyContext = (): Context => Object.create(null) as Context;

afterEach(() => {
  configureLogging(null);
});

test("ctx.log and the error id share the request id, and secrets are redacted", async () => {
  const records: LogRecord[] = [];
  const app = new Elysia()
    .use(
      whippet({
        secret: SECRET,
        context: emptyContext,
        production: true,
        logging: { channels: { memory: { driver: "custom", write: (record) => void records.push(record) } } },
      }),
    )
    .get("/hello", ({ whippet: ctx }) => {
      ctx.log.info("hello", { authorization: "Bearer abc" });
      throw new Error("boom");
    });
  const response = await app.handle(new Request("http://localhost/hello"));
  expect(response.status).toBe(500);
  const page = await response.text();
  const [hello, failure] = records;
  expect(hello).toMatchObject({ level: "info", message: "hello", fields: { authorization: "[redacted]" } });
  expect(failure).toMatchObject({ level: "error", message: "server error", fields: { error: { message: "boom" } } });
  expect(hello?.requestId).toBeDefined();
  expect(failure?.requestId).toBe(hello?.requestId ?? "");
  expect(page).toContain(hello?.requestId ?? "missing");
});
