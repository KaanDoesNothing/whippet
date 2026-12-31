/**
 * A worker for the supervisor tests (decision 0700): a tiny Elysia app that listens like a built server does and
 * speaks the worker side of the IPC protocol.
 */
import { Elysia } from "elysia";
import { existsSync } from "node:fs";
import { reportStartFailure, serveAsWorker } from "../../../../src/cli/workers";

if (Bun.env.TEST_FAIL_FILE !== undefined && existsSync(Bun.env.TEST_FAIL_FILE)) {
  reportStartFailure(new Error("told to fail"));
}
const app = new Elysia()
  .get("/", () => `worker ${String(process.pid)}`)
  .get("/slow", async () => {
    await Bun.sleep(300);
    return `slow ${String(process.pid)}`;
  })
  .get("/crash", () => {
    setTimeout(() => process.exit(3), 10);
    return "bye";
  });
try {
  app.listen({ port: Number(Bun.env.PORT), hostname: "127.0.0.1", reusePort: Bun.env.WHIPPET_REUSE_PORT === "1" });
} catch (error) {
  reportStartFailure(error);
}
serveAsWorker(app, 2000);
