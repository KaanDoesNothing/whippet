/**
 * Runs the language server in this process and talks to it over the protocol through in-memory streams, the
 * way VS Code talks to it over stdio.
 */
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import {
  createConnection,
  createProtocolConnection,
  StreamMessageReader,
  StreamMessageWriter,
  type Diagnostic,
  type ProtocolConnection,
  type PublishDiagnosticsParams,
} from "vscode-languageserver/node";
import { startServer } from "../src/server/server";

export const FIXTURES = join(import.meta.dir, "fixtures", "app");

/** A `file:` URI under the fixture project. */
export function fixtureUri(path: string): string {
  return pathToFileURL(join(FIXTURES, path)).href;
}

export interface TestClient {
  readonly connection: ProtocolConnection;
  /** Opens a document with `text`, or with the file's text on disk. */
  open(path: string, text?: string): Promise<string>;
  change(uri: string, text: string): void;
  /** The next diagnostics published for `uri` at `version` or later. */
  diagnostics(uri: string, version?: number): Promise<Diagnostic[]>;
  dispose(): void;
}

/** Starts a server and an initialized client connected to it. */
export async function startClient(): Promise<TestClient> {
  const toServer = new PassThrough();
  const toClient = new PassThrough();
  const server = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient));
  startServer(server, { fallbackFrom: join(import.meta.dir, "..", "src", "server", "main.ts") });
  const connection = createProtocolConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer));

  const published = new Map<string, PublishDiagnosticsParams>();
  const waiting: { uri: string; version: number; resolve: (d: Diagnostic[]) => void }[] = [];
  connection.onNotification("textDocument/publishDiagnostics", (params: PublishDiagnosticsParams) => {
    published.set(params.uri, params);
    for (const wait of [...waiting]) {
      if (wait.uri === params.uri && (params.version ?? 0) >= wait.version) {
        waiting.splice(waiting.indexOf(wait), 1);
        wait.resolve(params.diagnostics);
      }
    }
  });
  connection.listen();
  await connection.sendRequest("initialize", {
    processId: null,
    rootUri: pathToFileURL(FIXTURES).href,
    capabilities: {},
    initializationOptions: { typeCheckDelay: 0, docsUrl: "https://docs.example/" },
  });
  await connection.sendNotification("initialized", {});

  const versions = new Map<string, number>();
  return {
    connection,
    async open(path, text) {
      const uri = fixtureUri(path);
      const content = text ?? (await Bun.file(join(FIXTURES, path)).text());
      versions.set(uri, 1);
      await connection.sendNotification("textDocument/didOpen", {
        textDocument: { uri, languageId: "whippet", version: 1, text: content },
      });
      return uri;
    },
    change(uri, text) {
      const version = (versions.get(uri) ?? 1) + 1;
      versions.set(uri, version);
      void connection.sendNotification("textDocument/didChange", {
        textDocument: { uri, version },
        contentChanges: [{ text }],
      });
    },
    diagnostics(uri, version = versions.get(uri) ?? 1) {
      const already = published.get(uri);
      if (already !== undefined && (already.version ?? 0) >= version) return Promise.resolve(already.diagnostics);
      return new Promise((resolve) => {
        waiting.push({ uri, version, resolve });
      });
    },
    dispose() {
      connection.dispose();
      server.dispose();
    },
  };
}

/** The `{ line, character }` of the first `marker` in `text`, plus `delta` characters. */
export function positionOf(text: string, marker: string, delta = 0): { line: number; character: number } {
  const offset = text.indexOf(marker);
  if (offset === -1) throw new Error(`Marker not found: ${marker}`);
  const before = text.slice(0, offset + delta);
  const line = before.split("\n").length - 1;
  return { line, character: before.length - before.lastIndexOf("\n") - 1 };
}
