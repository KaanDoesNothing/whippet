/**
 * What `whippet dev`, `build` and `start` need to know about a project folder: its source files and the
 * optional `app/server.ts` that extends the generated Elysia app (decision 0121).
 */
import type { AnyElysia } from "elysia";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

/** Folders that never hold project sources: dependencies, version control, build output and generated types. */
export const IGNORED_DIRS: ReadonlySet<string> = new Set(["node_modules", ".git", "dist", ".whippet", ".vercel"]);

/**
 * Every file under `root` whose name ends with `extension`, skipping {@link IGNORED_DIRS} and dot folders.
 * Paths are absolute and sorted, so output does not depend on the file system's order.
 *
 * @example
 * ```ts
 * const templates = await listFiles("/repo/site", ".whip");
 * ```
 */
export async function listFiles(root: string, extension: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".")) await walk(path);
      } else if (entry.name.endsWith(extension)) {
        found.push(path);
      }
    }
  };
  await walk(root);
  return found.sort();
}

/**
 * What `app/server.ts` may default-export: an Elysia instance, used as a plugin of the app, or a function that
 * receives the app and returns it with more routes, plugins or hooks.
 *
 * @example
 * ```ts
 * // app/server.ts
 * import { Elysia } from "elysia";
 * export default new Elysia().get("/api/health", () => ({ ok: true }));
 * // or, with `session`, `whippet` and `render` typed in the routes (decision 0130):
 * export default defineServer((app) => app.post("/logout", async ({ session }) => session.clear()));
 * ```
 */
export type ServerExtension = AnyElysia | ((app: AnyElysia) => AnyElysia | Promise<AnyElysia>);

/**
 * Path of the project's optional server extension, or `null` when there is none.
 *
 * @example
 * ```ts
 * serverEntry("/repo/site"); // "/repo/site/app/server.ts" when it exists
 * ```
 */
export function serverEntry(root: string): string | null {
  const path = join(root, "app", "server.ts");
  return existsSync(path) ? path : null;
}

function isElysia(value: unknown): value is AnyElysia {
  // Checked by shape, not `instanceof`: the project may resolve its own copy of Elysia.
  return typeof value === "object" && value !== null && "use" in value && "handle" in value;
}

/**
 * Applies the default export of `app/server.ts` to `app`. An instance is mounted with `app.use()`; a function is
 * called with the app. Anything else is a mistake worth a clear message.
 *
 * @example
 * ```ts
 * const app = await applyServer(await createApp(config, { root }), await import("./app/server.ts"), "app/server.ts");
 * ```
 */
export async function applyServer(app: AnyElysia, module: unknown, path: string): Promise<AnyElysia> {
  const extension = typeof module === "object" && module !== null && "default" in module ? module.default : undefined;
  if (isElysia(extension)) return app.use(extension);
  if (typeof extension === "function") {
    // The value came from user code; the signature is documented in ServerExtension and checked below.
    const result = await (extension as (app: AnyElysia) => unknown)(app);
    if (isElysia(result)) return result;
    throw new TypeError(`The function exported by ${path} must return the Elysia app it received.`);
  }
  throw new TypeError(
    `${path} must default-export an Elysia instance or a function that receives the app, for example ` +
      '`export default new Elysia().get("/api/health", () => ({ ok: true }))`.',
  );
}
