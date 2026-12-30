/**
 * Builds the docs, serves `dist/` and rebuilds when a page, sample or build file changes.
 * Each build runs in a fresh process, because Bun caches imported `.whip` modules for the life of a process.
 *
 * Run with `bun run docs:dev` from the repository root, then open http://localhost:4321.
 */
import { watch } from "node:fs";
import { join, normalize } from "node:path";

const here = import.meta.dir;
const dist = join(here, "dist");
const port = Number(Bun.env.PORT ?? 4321);

async function rebuild(): Promise<void> {
  const proc = Bun.spawn([process.execPath, "build.ts"], { cwd: here, stdout: "inherit", stderr: "inherit" });
  if ((await proc.exited) !== 0) console.error("Build failed; serving the last good build.");
}

/** `/reference/elements` -> `dist/reference/elements.html`; files with an extension are served as they are. */
function fileFor(pathname: string): string | null {
  const clean = normalize(decodeURIComponent(pathname)).replaceAll("\\", "/");
  if (clean.includes("..")) return null;
  if (clean === "/") return join(dist, "index.html");
  return join(dist, /\.[a-z0-9]+$/i.test(clean) ? clean : `${clean.replace(/\/$/, "")}.html`);
}

await rebuild();

let timer: Timer | undefined;
let running = Promise.resolve();
for (const dir of ["src", "lib", "client", "../../packages/whippet/src"]) {
  watch(join(here, dir), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      running = running.then(rebuild);
    }, 150);
  });
}

Bun.serve({
  port,
  async fetch(request) {
    const file = fileFor(new URL(request.url).pathname);
    if (file && (await Bun.file(file).exists())) return new Response(Bun.file(file));
    return new Response("Not found", { status: 404 });
  },
});
console.log(`Docs at http://localhost:${port}`);
