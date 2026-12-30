// The bundled server is what VS Code runs, with Node, not Bun. This builds `dist/` and talks to it over stdio.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, type ChildProcessByStdio } from "node:child_process";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import {
  createProtocolConnection,
  StreamMessageReader,
  StreamMessageWriter,
  type Hover,
  type ProtocolConnection,
  type PublishDiagnosticsParams,
} from "vscode-languageserver/node";
import manifest from "../package.json";
import { fixtureUri } from "./lsp";

const root = join(import.meta.dir, "..");
const node = Bun.which("node");

describe.skipIf(node === null)("the bundled server under Node", () => {
  let child: ChildProcessByStdio<Writable, Readable, null>;
  let connection: ProtocolConnection;

  beforeAll(async () => {
    const build = Bun.spawnSync(["bun", "build.ts"], { cwd: root, stderr: "pipe" });
    expect({ code: build.exitCode, stderr: build.stderr.toString() }).toEqual({ code: 0, stderr: "" });
    child = spawn(node ?? "node", [join(root, "dist", "server.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
    connection = createProtocolConnection(new StreamMessageReader(child.stdout), new StreamMessageWriter(child.stdin));
    connection.listen();
    await connection.sendRequest("initialize", {
      processId: null,
      rootUri: null,
      capabilities: {},
      initializationOptions: { typeCheckDelay: 0 },
    });
    await connection.sendNotification("initialized", {});
  }, 60_000);

  // Windows keeps the native binding in dist/ locked until the process has exited, and the next build removes it.
  afterAll(async () => {
    connection.dispose();
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await exited;
  });

  test("the manifest points at the built files", async () => {
    expect(await Bun.file(join(root, manifest.main)).exists()).toBe(true);
    expect(await Bun.file(join(root, "dist", "lib.es2024.d.ts")).exists()).toBe(true);
  });

  test("reports type errors, hovers and formats", async () => {
    const uri = fixtureUri("views/Bundled.whip");
    const text = '@import StatTile from "../components/StatTile.whip"\n\nStatTile(lable="x"  value="1")\n';
    const published = new Promise<PublishDiagnosticsParams>((resolve) => {
      connection.onNotification("textDocument/publishDiagnostics", resolve);
    });
    await connection.sendNotification("textDocument/didOpen", {
      textDocument: { uri, languageId: "whippet", version: 1, text },
    });
    const { diagnostics } = await published;
    expect(diagnostics.map((d) => d.code)).toEqual(["WHIP5002"]);
    expect(diagnostics[0]?.codeDescription?.href).toBe("http://localhost:4321/errors/whip5002");

    const hover: Hover | null = await connection.sendRequest("textDocument/hover", {
      textDocument: { uri },
      position: { line: 2, character: 22 },
    });
    expect(JSON.stringify(hover?.contents)).toContain("value: string");

    const edits: { newText: string }[] = await connection.sendRequest("textDocument/formatting", {
      textDocument: { uri },
      options: { tabSize: 2, insertSpaces: true },
    });
    expect(edits.map((edit) => edit.newText)).toEqual([
      '@import StatTile from "../components/StatTile.whip"\n\nStatTile(lable="x" value="1")\n',
    ]);
  }, 60_000);
});
