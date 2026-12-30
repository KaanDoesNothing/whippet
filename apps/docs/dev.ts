/**
 * Builds the docs, serves `dist/` and rebuilds when a page, sample or build file changes.
 * Each build runs in a fresh process, because Bun caches imported `.whip` modules for the life of a process.
 *
 * Run with `bun run docs:dev` from the repository root, then open http://localhost:4321.
 */
import { watch } from "node:fs";
import { join } from "node:path";
import { serveDist } from "./lib/serve";

const here = import.meta.dir;
const dist = join(here, "dist");
const port = Number(Bun.env.PORT ?? 4321);

async function rebuild(): Promise<void> {
  const proc = Bun.spawn([process.execPath, "build.ts"], { cwd: here, stdout: "inherit", stderr: "inherit" });
  if ((await proc.exited) !== 0) console.error("Build failed; serving the last good build.");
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

serveDist(dist, port);
console.log(`Docs at http://localhost:${port}`);
