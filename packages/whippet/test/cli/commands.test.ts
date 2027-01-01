import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { main, type CliIo } from "../../src/cli";
import { parseServeArgs, runServeCommand, untilStopped } from "../../src/cli/commands";
import { removeProject, tempProject, until } from "./helpers";

const roots: string[] = [];
// `whippet start` sets NODE_ENV and PORT for the process; later tests of other commands must not see them.
const ENV_KEYS = ["NODE_ENV", "PORT", "HOST"] as const;
const savedEnv = ENV_KEYS.map((key) => [key, Bun.env[key]] as const);
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
  for (const [key, value] of savedEnv) {
    if (value === undefined) Reflect.deleteProperty(Bun.env, key);
    else Bun.env[key] = value;
  }
});

function capture(cwd: string): CliIo & { out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { cwd, out, err, stdout: (t) => out.push(t), stderr: (t) => err.push(t) };
}

describe("parseServeArgs", () => {
  const cwd = join(import.meta.dir, "..");

  test("reads --root relative to the working directory and --port", () => {
    expect(parseServeArgs([], cwd)).toEqual({ root: cwd });
    expect(parseServeArgs(["--root", "cli", "--port", "8080"], cwd)).toEqual({ root: join(cwd, "cli"), port: 8080 });
    expect(parseServeArgs(["--port", "0"], cwd)).toEqual({ root: cwd, port: 0 });
  });

  test("explains wrong options", () => {
    expect(parseServeArgs(["--port"], cwd)).toBe("--port needs a number from 0 to 65535.");
    expect(parseServeArgs(["--port", "80a"], cwd)).toBe("--port needs a number from 0 to 65535.");
    expect(parseServeArgs(["--port", "65536"], cwd)).toBe("--port needs a number from 0 to 65535.");
    expect(parseServeArgs(["--root"], cwd)).toBe("--root needs a folder.");
    expect(parseServeArgs(["--watch"], cwd)).toBe("Unknown option --watch.");
    expect(parseServeArgs(["--port", "1"], cwd, false)).toBe("Unknown option --port.");
    expect(parseServeArgs(["--root", "nowhere-at-all"], cwd)).toContain("does not exist");
  });
});

describe("whippet dev, build and start", () => {
  test("print usage for wrong options", async () => {
    const io = capture(process.cwd());
    expect(await main(["build", "--port", "1"], io)).toBe(2);
    expect(io.err.join("\n")).toContain(
      "Usage: whippet build [--prerender] [--compile [--target <t>] | --static [--spa] [--without-server] | --preset vercel] [--root <dir>]",
    );
    expect(await main(["dev", "--nope"], io)).toBe(2);
    expect(io.err.join("\n")).toContain("Usage: whippet dev [--port <n>] [--root <dir>]");
  });

  test("start explains that there is nothing to start", async () => {
    const root = tempProject({});
    roots.push(root);
    const io = capture(root);
    expect(await main(["start"], io)).toBe(1);
    expect(io.err.join("\n")).toContain("Run `whippet build` first.");
  });

  test("dev serves on PORT until stopped", async () => {
    const root = tempProject({ "app/pages/index.whip": "p Hi" });
    roots.push(root);
    const io = capture(root);
    let stop = (): void => undefined;
    const stopped = new Promise<void>((done) => (stop = done));
    const port = Bun.env.PORT;
    Bun.env.PORT = "0";
    try {
      const running = runServeCommand("dev", [], io, () => stopped);
      // The real app process starts here; this test only checks the command's life cycle (e2e.test.ts the rest).
      while (!io.out.some((line) => line.includes("serving"))) await Bun.sleep(25);
      stop();
      expect(await running).toBe(0);
    } finally {
      if (port === undefined) delete Bun.env.PORT;
      else Bun.env.PORT = port;
    }
  });

  test("build and start run a project without pages in this process", async () => {
    const root = tempProject({
      "whippet.config.ts": `export default { secret: "${"s".repeat(32)}" };\n`,
      "app/server.ts": 'export default (app) => app.get("/", () => "no pages");\n',
    });
    roots.push(root);
    const io = capture(root);
    expect(await main(["build"], io)).toBe(0);
    const env = { NODE_ENV: Bun.env.NODE_ENV, PORT: Bun.env.PORT, HOST: Bun.env.HOST };
    Bun.env.HOST = "127.0.0.1";
    // The bundle prints its address with console.log, which this test cannot capture: take a free port first.
    const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
    const port = String(probe.port);
    await probe.stop(true);
    let stop = (): void => undefined;
    const stopped = new Promise<void>((done) => (stop = done));
    try {
      const running = runServeCommand("start", ["--port", port], io, () => stopped);
      const url = `http://127.0.0.1:${port}/`;
      await until(async () => (await fetch(url).catch(() => null))?.ok === true);
      expect(await (await fetch(url)).text()).toBe("no pages");
      stop();
      expect(await running).toBe(0);
    } finally {
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) Reflect.deleteProperty(Bun.env, key);
        else Bun.env[key] = value;
      }
    }
  });

  test("dev and start say in one line when the port is in use (decision 0875)", async () => {
    const root = tempProject({
      "whippet.config.ts": `export default { secret: "${"s".repeat(32)}" };\n`,
      "app/pages/index.whip": "p Hi",
    });
    roots.push(root);
    const io = capture(root);
    expect(await main(["build"], io)).toBe(0);
    // Taken the way a second terminal takes them: `dev` listens on localhost, `start` on every interface.
    const busyDev = Bun.serve({ port: 0, hostname: "localhost", fetch: () => new Response("busy") });
    const busyStart = Bun.serve({ port: 0, hostname: "0.0.0.0", fetch: () => new Response("busy") });
    const host = Bun.env.HOST;
    Bun.env.HOST = "0.0.0.0";
    try {
      const never = new Promise<void>(() => undefined);
      const dev = capture(root);
      expect(await runServeCommand("dev", ["--port", String(busyDev.port)], dev, () => never)).toBe(1);
      const start = capture(root);
      expect(await runServeCommand("start", ["--port", String(busyStart.port)], start, () => never)).toBe(1);
      for (const [command, err, port] of [
        ["dev", dev.err, busyDev.port ?? 0],
        ["start", start.err, busyStart.port ?? 0],
      ] as const) {
        expect(err).toEqual([
          `whippet ${command}: port ${String(port)} is already in use, probably by another server still running. ` +
            `Stop it, or pick another port: whippet ${command} --port ${String(port + 1)} ` +
            `(or PORT=${String(port + 1)}).`,
        ]);
      }
    } finally {
      await busyDev.stop(true);
      await busyStart.stop(true);
      if (host === undefined) delete Bun.env.HOST;
      else Bun.env.HOST = host;
    }
  });

  test("start says in one line when a startup check fails", async () => {
    const root = tempProject({
      "whippet.config.ts": 'export default { secret: Bun.env.FIRST_HOUR_SECRET ?? "" };\n',
      "app/pages/index.whip": "p Hi",
    });
    roots.push(root);
    const io = capture(root);
    expect(await main(["build"], io)).toBe(0);
    const never = new Promise<void>(() => undefined);
    expect(await runServeCommand("start", ["--port", "0"], io, () => never)).toBe(1);
    expect(io.err).toHaveLength(1);
    expect(io.err[0]).toStartWith("whippet start: secret is empty. Is WHIPPET_SECRET set?");
  });

  test("untilStopped resolves on SIGINT or SIGTERM and removes its listeners", async () => {
    const before = process.listenerCount("SIGINT");
    const stopped = untilStopped();
    expect(process.listenerCount("SIGINT")).toBe(before + 1);
    process.emit("SIGTERM");
    await stopped;
    expect(process.listenerCount("SIGINT")).toBe(before);
  });

  test("the usage lists the commands", async () => {
    const io = capture(process.cwd());
    expect(await main(["--help"], io)).toBe(0);
    expect(io.out.join("\n")).toMatch(/dev \[--port <n>\] \[--root <dir>\][\s\S]*build[\s\S]*start/);
  });
});
