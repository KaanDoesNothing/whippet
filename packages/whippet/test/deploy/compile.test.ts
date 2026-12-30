/**
 * `whippet build --compile` (decisions 0300 and 0301): the argument parsing, and an executable of
 * `examples/site` for this machine, run from an empty folder so it can only serve what it embeds.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runBuild } from "../../src/cli/build";
import { parseDeployArgs } from "../../src/cli/commands";
import { compileExecutable, executableName } from "../../src/cli/compile";
import { isCompileTarget } from "../../src/cli/compile-targets";
import { extractEmbedded, EMBED_MANIFEST } from "../../src/cli/embedded";
import { removeProject } from "../cli/helpers";

const SITE = fileURLToPath(new URL("../../../../examples/site", import.meta.url));
/** Inside `.whippet/`, which is ignored by git, `whippet check` and the build's own file scan. */
const OUTDIR = ".whippet/compile-test";
const SECRET = "test-only-secret-of-at-least-32-bytes";

const cleanup: string[] = [];
afterAll(() => {
  for (const path of cleanup) removeProject(path);
});

describe("parseDeployArgs", () => {
  test("reads the deploy flags and leaves the rest", () => {
    expect(parseDeployArgs(["--root", "site"])).toEqual({ mode: "server", prerender: false, rest: ["--root", "site"] });
    expect(parseDeployArgs(["--compile", "--target", "bun-linux-x64", "--prerender"])).toEqual({
      mode: "compile",
      target: "bun-linux-x64",
      prerender: true,
      rest: [],
    });
    expect(parseDeployArgs(["--static"])).toEqual({ mode: "static", prerender: false, rest: [] });
  });

  test("refuses combinations that make no sense", () => {
    expect(parseDeployArgs(["--static", "--compile"])).toContain("cannot be combined");
    expect(parseDeployArgs(["--target", "bun-linux-x64"])).toBe("--target needs --compile.");
    expect(parseDeployArgs(["--compile", "--target"])).toContain("--target needs one of: bun-linux-x64");
    expect(parseDeployArgs(["--compile", "--target", "linux"])).toContain("Unknown --target linux.");
  });
});

describe("executableName and targets", () => {
  test("names the executable for the target's platform", () => {
    expect(executableName("bun-windows-x64")).toBe("server.exe");
    expect(executableName("bun-linux-arm64-musl")).toBe("server");
    expect(executableName(undefined, "win32")).toBe("server.exe");
    expect(executableName(undefined, "linux")).toBe("server");
    expect(isCompileTarget("bun-darwin-arm64")).toBe(true);
    expect(isCompileTarget("bun-linux")).toBe(false);
  });
});

describe("extractEmbedded", () => {
  test("copies the listed files once, with the build time, and reuses a complete copy", async () => {
    const from = mkdtempSync(join(tmpdir(), "whippet-embed-from-"));
    const into = mkdtempSync(join(tmpdir(), "whippet-embed-into-"));
    cleanup.push(from, into);
    mkdirSync(join(from, "public"), { recursive: true });
    writeFileSync(join(from, "public", "a.txt"), "A");
    const builtAt = Date.UTC(2026, 0, 2);
    writeFileSync(join(from, EMBED_MANIFEST), JSON.stringify({ id: "test", builtAt, files: ["public/a.txt"] }));
    const root = await extractEmbedded(from, into);
    expect(root).toBe(join(into, "whippet-test"));
    expect(await Bun.file(join(root, "public", "a.txt")).text()).toBe("A");
    expect((await Bun.file(join(root, "public", "a.txt")).stat()).mtime.getTime()).toBe(builtAt);
    writeFileSync(join(from, "public", "a.txt"), "changed");
    expect(await extractEmbedded(from, into)).toBe(root);
    expect(await Bun.file(join(root, "public", "a.txt")).text()).toBe("A");
    expect(readdirSync(into)).toEqual(["whippet-test"]);
  });

  test("refuses a manifest that is not a file list", async () => {
    const from = mkdtempSync(join(tmpdir(), "whippet-embed-bad-"));
    cleanup.push(from);
    writeFileSync(join(from, EMBED_MANIFEST), JSON.stringify({ id: 1 }));
    await expect(extractEmbedded(from, from)).rejects.toThrow("is not a file list");
  });
});

/** Starts `command` and resolves the address it prints once it listens. */
async function listen(command: string[], cwd: string, env: Record<string, string>) {
  const proc = Bun.spawn(command, { cwd, env: { ...Bun.env, ...env }, stdout: "pipe", stderr: "pipe" });
  const reader = proc.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let out = "";
  for (;;) {
    const match = /listening on (http:\/\/\S+)/.exec(out);
    if (match?.[1] !== undefined) return { proc, url: match[1] };
    const { value, done } = await reader.read();
    if (done) throw new Error(`exited without listening:\n${out}\n${await new Response(proc.stderr).text()}`);
    out += value;
  }
}

describe("whippet build --compile on examples/site", () => {
  test("the executable serves pages, public files, a server route, a prerendered page and the health check", async () => {
    const outdir = join(SITE, OUTDIR);
    cleanup.push(outdir);
    const errors: string[] = [];
    const log: string[] = [];
    const io = { log: (t: string) => log.push(t), error: (t: string) => errors.push(t) };
    expect(await runBuild({ root: SITE, outdir: OUTDIR, ...io })).toBe(0);
    // A prerendered page is served before any route (decision 0165); written by hand, because the site's
    // pages read the session and are not prerendered by its config.
    mkdirSync(join(outdir, "public", "about"), { recursive: true });
    writeFileSync(join(outdir, "public", "about", "index.html"), "<p>prerendered about</p>");
    expect(await compileExecutable({ root: SITE, outdir: OUTDIR, ...io })).toBe(0);
    expect(errors).toEqual([]);
    const name = executableName(undefined);
    expect(log.at(-1)).toContain(`embedded into ${OUTDIR}/${name} for this machine`);

    // An empty working folder and temp folder: nothing of the project is reachable from the process.
    const cwd = mkdtempSync(join(tmpdir(), "whippet-exe-cwd-"));
    const temp = mkdtempSync(join(tmpdir(), "whippet-exe-tmp-"));
    cleanup.push(cwd, temp);
    const { proc, url } = await listen([join(outdir, name)], cwd, {
      PORT: "0",
      HOST: "127.0.0.1",
      WHIPPET_SECRET: SECRET,
      NODE_ENV: "",
      TMPDIR: temp,
      TEMP: temp,
      TMP: temp,
    });
    try {
      const home = await fetch(url);
      expect(home.status).toBe(200);
      expect(await home.text()).toContain("<!DOCTYPE html>");
      const robots = await fetch(`${url}robots.txt`);
      expect(robots.status).toBe(200);
      expect(await robots.text()).toContain("User-agent: *");
      const user = await fetch(`${url}api/users/1`);
      expect(user.status).toBe(200);
      expect(((await user.json()) as { name: string }).name).toBe("Ada Lovelace");
      expect(await (await fetch(`${url}about`)).text()).toBe("<p>prerendered about</p>");
      const health = await fetch(`${url}_whippet/health`);
      expect(health.status).toBe(200);
      expect(((await health.json()) as { status: string }).status).toBe("ok");
      // Imported images, from the copy of the build (decision 0371): immutable, and SVG sandboxed.
      const logo = readdirSync(join(outdir, "_whippet", "assets")).find((file) => /^whippet\.\w+\.svg$/.test(file));
      const asset = await fetch(`${url}_whippet/assets/${logo ?? "missing"}`);
      expect(asset.status).toBe(200);
      expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(asset.headers.get("content-security-policy")).toBe("sandbox");
      // The build was copied out of the executable into the temp folder, not into the working folder.
      expect(readdirSync(temp).some((entry) => entry.startsWith("whippet-"))).toBe(true);
      expect(readdirSync(cwd)).toEqual([]);
    } finally {
      proc.kill();
      await proc.exited;
    }
    expect(existsSync(join(outdir, "server.js"))).toBe(true);
  }, 180_000);
});
