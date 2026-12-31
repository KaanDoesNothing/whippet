/**
 * The blog's API: a separate, tiny server the SPA fetches from in the browser (decision 0509). Any API works; this
 * one is plain `Bun.serve` so the example shows that the backend does not have to be Whippet. It answers
 * `GET /posts?page=n` and `GET /posts/:id` with JSON and allows the site's origin with CORS (no cookies).
 *
 * `bun api/server.ts` serves it on port 4319, the example's `apiBase`.
 */

/** A post as the API stores it. */
interface Post {
  readonly id: number;
  readonly title: string;
  readonly excerpt: string;
  readonly body: string;
}

const PER_PAGE = 3;

const POSTS: readonly Post[] = Array.from({ length: 7 }, (_, i) => ({
  id: i + 1,
  title: `Post number ${String(i + 1)}`,
  excerpt: `A short look at topic ${String(i + 1)}.`,
  body: `The whole text of post ${String(i + 1)}, loaded from the API.`,
}));

/** The running API: its address, the requests it answered, and a knob for slow answers in tests. */
export interface BlogApi {
  readonly url: string;
  /** Request paths with their query, in order. */
  readonly requests: string[];
  /** Milliseconds to wait before answering paths that start with the key, such as `"/posts?page=1"`. */
  readonly delays: Map<string, number>;
  /** Paths that answer 500, to show the error state. */
  readonly failing: Set<string>;
  stop(): Promise<void>;
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "access-control-allow-origin": "*" } });
}

/**
 * Starts the API on `port` (0 for any free port).
 *
 * @example
 * ```ts
 * const api = startBlogApi(4319);
 * ```
 */
export function startBlogApi(port: number): BlogApi {
  const requests: string[] = [];
  const delays = new Map<string, number>();
  const failing = new Set<string>();
  const server = Bun.serve({
    port,
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname + url.search;
      requests.push(path);
      for (const [prefix, ms] of delays) if (path.startsWith(prefix)) await Bun.sleep(ms);
      if (failing.has(path)) return json({ error: "The database is resting." }, 500);
      if (url.pathname === "/posts") {
        const pages = Math.ceil(POSTS.length / PER_PAGE);
        const page = Math.min(Math.max(Number(url.searchParams.get("page") ?? "1") || 1, 1), pages);
        const posts = POSTS.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(({ id, title, excerpt }) => ({
          id,
          title,
          excerpt,
        }));
        return json({ page, pages, posts });
      }
      const match = /^\/posts\/(\d+)$/.exec(url.pathname);
      const post = match === null ? undefined : POSTS.find((item) => item.id === Number(match[1]));
      if (post !== undefined) return json(post);
      return json({ error: "Not found" }, 404);
    },
  });
  return {
    url: `http://127.0.0.1:${String(server.port)}`,
    requests,
    delays,
    failing,
    stop: () => server.stop(true),
  };
}

if (import.meta.main) {
  const api = startBlogApi(4319);
  console.log(`blog API on ${api.url}`);
}
