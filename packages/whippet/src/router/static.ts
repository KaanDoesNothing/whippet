/**
 * Static files from `public/` (decision 0113). A request path is mapped to a file only when every decoded segment
 * is a plain name: no `..`, no hidden files, no separators or drive letters, and the real path, after symbolic
 * links, still lies inside the directory. Anything else is not a static file and falls through to the routes.
 */
import { existsSync, realpathSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileResponse, type FileOptions } from "../server/cache";

// Separators, Windows drive and stream syntax, NUL and other control characters.
// eslint-disable-next-line no-control-regex -- matching control characters is the point of this pattern.
const UNSAFE = /[/\\:\u0000-\u001f\u007f]/;

/**
 * The segments of a URL path as file names, or `null` when one of them could leave the directory or name a
 * hidden file.
 *
 * @example
 * ```ts
 * safeSegments("/img/logo%20big.png"); // ["img", "logo big.png"]
 * safeSegments("/%2e%2e/secret"); // null
 * ```
 */
export function safeSegments(pathname: string): string[] | null {
  const segments: string[] = [];
  for (const raw of pathname.split("/").slice(1)) {
    let name: string;
    try {
      name = decodeURIComponent(raw);
    } catch {
      return null;
    }
    // An empty segment (`//` or a trailing `/`) and dot files, `.` and `..` included, are never served.
    if (name === "" || name.startsWith(".") || UNSAFE.test(name)) return null;
    // Windows ignores trailing dots and spaces, so `secret.txt.` would open `secret.txt`.
    if (/[. ]$/.test(name)) return null;
    segments.push(name);
  }
  return segments.length === 0 ? null : segments;
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== "" && !rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel);
}

/**
 * Whether a resolved path inside `root` reaches a hidden file or directory. The request's own segments were
 * checked already, but on Windows an 8.3 short name such as `ENV~1` opens `.env`, and a symbolic link may point
 * at a hidden file, so the real path is checked again (decision 0201).
 */
function hidden(root: string, real: string): boolean {
  return relative(root, real)
    .split(sep)
    .some((name) => name.startsWith("."));
}

/**
 * Serves files from a directory. Returns the file response for `GET` and `HEAD` requests whose path names a
 * regular file inside `dir`, and `null` otherwise. `options` sets `Cache-Control` and compression (decision 0253).
 *
 * @example
 * ```ts
 * const serve = staticFiles("/repo/public");
 * app.onRequest(async ({ request }) => (await serve(request)) ?? undefined);
 * ```
 */
export function staticFiles(dir: string, options: FileOptions = {}): (request: Request) => Promise<Response | null> {
  if (!existsSync(resolve(dir))) {
    // Without this, the app stops at start with a bare ENOENT from realpathSync.
    throw new Error(
      `whippet: public: the folder ${resolve(dir)} does not exist. Create it, or leave out the \`public\` option.`,
    );
  }
  const root = realpathSync(resolve(dir));
  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    const segments = safeSegments(new URL(request.url).pathname);
    if (segments === null) return null;
    const path = join(root, ...segments);
    if (!inside(root, path)) return null;
    try {
      // The real path catches symbolic links that point outside the directory.
      const real = await realpath(path);
      if (!inside(root, real) || hidden(root, real) || !(await stat(real)).isFile()) return null;
      // ETag, Last-Modified, 304s and compression (decision 0253).
      return await fileResponse(request, real, options);
    } catch {
      return null;
    }
  };
}

/**
 * Serves from several `staticFiles` handlers, the last one first: a project's `public/robots.txt` wins over a base
 * layer's (decision 0433).
 *
 * @example
 * ```ts
 * const serve = layeredFiles([staticFiles("/repo/base/public"), staticFiles("/repo/site/public")]);
 * ```
 */
export function layeredFiles(
  handlers: readonly ((request: Request) => Promise<Response | null>)[],
): (request: Request) => Promise<Response | null> {
  if (handlers.length === 1 && handlers[0] !== undefined) return handlers[0];
  return async (request) => {
    for (let index = handlers.length - 1; index >= 0; index--) {
      const response = await handlers[index]?.(request);
      if (response !== undefined && response !== null) return response;
    }
    return null;
  };
}
