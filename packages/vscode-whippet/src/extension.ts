/**
 * The VS Code side of the extension: starts the Whippet language server and hands it `.whip` documents. The
 * server is a Node program bundled next to this file (decision 0230).
 */
import { join } from "node:path";
import { workspace, type ExtensionContext } from "vscode";
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from "vscode-languageclient/node";

let client: LanguageClient | undefined;

/**
 * Called by VS Code when a `.whip` file is opened.
 *
 * @example
 * ```ts
 * // package.json: "main": "./dist/extension.cjs", "activationEvents": ["onLanguage:whippet"]
 * ```
 */
export async function activate(context: ExtensionContext): Promise<void> {
  const module = context.asAbsolutePath(join("dist", "server.mjs"));
  const serverOptions: ServerOptions = {
    run: { module, transport: TransportKind.stdio },
    debug: { module, transport: TransportKind.stdio, options: { execArgv: ["--nolazy", "--inspect=6009"] } },
  };
  const settings = workspace.getConfiguration("whippet");
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ scheme: "file", language: "whippet" }],
    initializationOptions: {
      docsUrl: settings.get<string>("docsUrl"),
      typeCheckDelay: settings.get<number>("typeCheckDelay"),
    },
    // Settings are pulled by the server with `workspace/configuration`; these are only the first values.
    synchronize: {
      // Templates import each other and TypeScript modules; a change on disk can change the types of an open file.
      fileEvents: workspace.createFileSystemWatcher("**/{*.whip,*.ts,*.mts,*.cts,tsconfig.json,package.json}"),
    },
  };
  client = new LanguageClient("whippet", "Whippet", serverOptions, clientOptions);
  await client.start();
}

/**
 * Called by VS Code on shutdown: stops the server.
 *
 * @example
 * ```ts
 * await deactivate();
 * ```
 */
export async function deactivate(): Promise<void> {
  await client?.dispose();
  client = undefined;
}
