/**
 * The magazine's two builds for tests: the full edition (`whippet build`, prerendered, served by the built server as
 * `whippet start` runs it) and the static edition (`whippet build --static` plus scripts/static-files.ts, served by
 * a plain file server as a static host would). Both write `dist/`, so a test run uses one at a time.
 */
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const cli = join(root, "..", "..", "packages", "whippet", "src", "cli.ts");
const SECRET = "test-only-secret-of-at-least-32-bytes";

/** The public folder of the last build. */
export const publicDir = join(root, "dist", "public");

async function run(command: string[], env: Record<string, string>): Promise<string> {
  const child = Bun.spawn(command, {
    cwd: root,
    env: { ...process.env, WHIPPET_SECRET: SECRET, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`${command.join(" ")} failed (${String(code)}):\n${out}\n${err}`);
  return `${out}\n${err}`;
}

/**
 * Builds the full edition with the Vercel preset into `.vercel/output` and returns the build's output.
 *
 * @example
 * ```ts
 * const log = await buildVercel();
 * ```
 */
export function buildVercel(): Promise<string> {
  return run([process.execPath, cli, "build", "--preset", "vercel"], { NODE_ENV: "production", MAGAZINE_STATIC: "" });
}

/**
 * Builds one edition into `dist/`.
 *
 * @example
 * ```ts
 * await buildEdition("static");
 * ```
 */
export async function buildEdition(edition: "full" | "static"): Promise<void> {
  // NODE_ENV=test would keep the newsletter list in memory; a build is a production build.
  const env = { NODE_ENV: "production", MAGAZINE_STATIC: edition === "static" ? "1" : "" };
  if (edition === "full") {
    await run([process.execPath, cli, "build"], env);
    return;
  }
  await run([process.execPath, cli, "build", "--static"], env);
  await run([process.execPath, join(root, "scripts", "static-files.ts")], env);
}

/** A free port on this machine. */
function freePort(): number {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = probe.port ?? 0;
  void probe.stop(true);
  return port;
}

/** A running server of a build. */
export interface Served {
  readonly url: string;
  stop(): Promise<void>;
}

/**
 * Starts the built server, `bun dist/server.js`, exactly as `whippet start` runs it, with its data in a temp
 * folder so the newsletter list of the test never mixes with a real one.
 *
 * @example
 * ```ts
 * const server = await startBuilt();
 * await fetch(server.url);
 * ```
 */
export async function startBuilt(): Promise<Served> {
  if (!existsSync(join(root, "dist", "server.js"))) throw new Error("Run buildEdition('full') first.");
  const port = freePort();
  const child = Bun.spawn([process.execPath, join(root, "dist", "server.js")], {
    cwd: join(root, "dist"),
    env: { ...process.env, WHIPPET_SECRET: SECRET, PORT: String(port), HOST: "127.0.0.1", NODE_ENV: "production" },
    stdout: "ignore",
    stderr: "inherit",
  });
  const url = `http://127.0.0.1:${String(port)}/`;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`${url}_whippet/health`)).ok) break;
    } catch {
      // Not listening yet.
    }
    await Bun.sleep(100);
  }
  return {
    url,
    async stop() {
      child.kill();
      await child.exited;
    },
  };
}

/**
 * Serves `dist/public` as a static host does: a file for each path, `index.html` for a folder, `404.html` with
 * status 404 for anything else. No security headers, no server code.
 *
 * @example
 * ```ts
 * const host = serveStatic();
 * ```
 */
export function serveStatic(): Served {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      if (path.includes("..")) return new Response("", { status: 400 });
      for (const candidate of [path, join(path, "index.html")]) {
        const file = join(publicDir, candidate);
        if (statSync(file, { throwIfNoEntry: false })?.isFile() === true) return new Response(Bun.file(file));
      }
      return new Response(Bun.file(join(publicDir, "404.html")), {
        status: 404,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  });
  return {
    url: `http://127.0.0.1:${String(server.port ?? 0)}/`,
    async stop() {
      await server.stop(true);
    },
  };
}
