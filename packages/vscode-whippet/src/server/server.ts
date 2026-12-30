/**
 * The Whippet language server: wires a protocol connection to the workspace and the features. `main.ts` runs it
 * over stdio; tests run it in the same process over in-memory streams.
 */
import {
  DidChangeConfigurationNotification,
  FileChangeType,
  TextDocumentSyncKind,
  TextDocuments,
  type Connection,
  type InitializeResult,
} from "vscode-languageserver";
import { TextDocument } from "vscode-languageserver-textdocument";
import { complete, resolveCompletion, type TsItemData } from "./completion";
import { toLspDiagnostic } from "./convert";
import { definition } from "./definition";
import { format } from "./format";
import { hover } from "./hover";
import { typeDiagnostics } from "./types";
import { createWorkspace, uriToPath } from "./workspace";

/** Settings under `whippet.` in VS Code, also accepted as initialization options. */
export interface Settings {
  /** Root of the docs site that error codes link to. */
  readonly docsUrl: string;
  /** Milliseconds between the last edit and type-checking. */
  readonly typeCheckDelay: number;
}

const DEFAULTS: Settings = { docsUrl: "http://localhost:4321", typeCheckDelay: 250 };

/** Options for {@link startServer}. */
export interface ServerOptions {
  /** A file to resolve `whippet-lang` from when a project cannot (see `WorkspaceOptions.fallbackFrom`). */
  readonly fallbackFrom: string;
}

function settingsFrom(value: unknown, current: Settings): Settings {
  if (typeof value !== "object" || value === null) return current;
  const docsUrl: unknown = Reflect.get(value, "docsUrl");
  const delay: unknown = Reflect.get(value, "typeCheckDelay");
  return {
    docsUrl: typeof docsUrl === "string" && docsUrl !== "" ? docsUrl : current.docsUrl,
    typeCheckDelay: typeof delay === "number" && delay >= 0 ? delay : current.typeCheckDelay,
  };
}

function isTsItemData(value: unknown): value is TsItemData {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "path") === "string" &&
    typeof Reflect.get(value, "offset") === "number" &&
    typeof Reflect.get(value, "name") === "string"
  );
}

/**
 * Serves `.whip` documents on `connection` and starts listening.
 *
 * @example
 * ```ts
 * import { createConnection, ProposedFeatures } from "vscode-languageserver/node";
 * startServer(createConnection(ProposedFeatures.all), { fallbackFrom: __filename });
 * ```
 */
export function startServer(connection: Connection, options: ServerOptions): void {
  const documents = new TextDocuments(TextDocument);
  const workspace = createWorkspace({ fallbackFrom: options.fallbackFrom });
  let settings = DEFAULTS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pathOf = (uri: string): string | null => (uri.startsWith("file:") ? uriToPath(uri) : null);

  const stateOf = (uri: string) => {
    const path = pathOf(uri);
    const document = documents.get(uri);
    if (path === null || document === undefined) return null;
    const state = workspace.whip(path);
    return state === undefined ? null : { path, document, state };
  };

  // One pass over every open document, yielding between files. A document edited during the pass has a new
  // version by the time its turn comes; its result is dropped and the next pass covers it.
  async function validateAll(): Promise<void> {
    for (const document of documents.all()) {
      await new Promise((resolve) => setImmediate(resolve));
      const version = document.version;
      const found = stateOf(document.uri);
      if (found === null) continue;
      const diagnostics = [...found.state.compilerDiagnostics, ...typeDiagnostics(found.state)].sort(
        (a, b) => a.span.start.offset - b.span.start.offset,
      );
      if (documents.get(document.uri)?.version !== version) continue;
      try {
        await connection.sendDiagnostics({
          uri: document.uri,
          version,
          diagnostics: diagnostics.map((d) => toLspDiagnostic(d, settings.docsUrl)),
        });
      } catch {
        // The client went away while the pass ran: nothing is left to report to.
        return;
      }
    }
  }

  const schedule = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void validateAll();
    }, settings.typeCheckDelay);
  };

  // Clients that support it are asked for the `whippet` settings and tell the server when they change (the pull
  // model); others push them with the change notification.
  let pull = false;
  const pullSettings = async (): Promise<void> => {
    settings = settingsFrom(await connection.workspace.getConfiguration("whippet"), settings);
    schedule();
  };

  connection.onInitialize((params): InitializeResult => {
    settings = settingsFrom(params.initializationOptions, settings);
    const client = params.capabilities.workspace;
    pull = client?.configuration === true && client.didChangeConfiguration?.dynamicRegistration === true;
    return {
      capabilities: {
        textDocumentSync: TextDocumentSyncKind.Incremental,
        hoverProvider: true,
        definitionProvider: true,
        completionProvider: { triggerCharacters: [".", "@", "(", " ", ":"], resolveProvider: true },
        documentFormattingProvider: true,
      },
      serverInfo: { name: "whippet" },
    };
  });

  connection.onInitialized(async () => {
    if (!pull) return;
    await connection.client.register(DidChangeConfigurationNotification.type, { section: "whippet" });
    await pullSettings();
  });

  connection.onDidChangeConfiguration((params) => {
    if (pull) {
      void pullSettings();
      return;
    }
    const section: unknown =
      typeof params.settings === "object" && params.settings !== null ? Reflect.get(params.settings, "whippet") : null;
    settings = settingsFrom(section, settings);
    schedule();
  });

  documents.onDidChangeContent(({ document }) => {
    const path = pathOf(document.uri);
    if (path === null) return;
    workspace.open(path, document.getText(), document.version);
    schedule();
  });

  documents.onDidClose(({ document }) => {
    const path = pathOf(document.uri);
    if (path !== null) workspace.close(path);
    void connection.sendDiagnostics({ uri: document.uri, diagnostics: [] });
    schedule();
  });

  connection.onDidChangeWatchedFiles(({ changes }) => {
    for (const change of changes) {
      const path = pathOf(change.uri);
      if (path !== null) workspace.changed(path, change.type !== FileChangeType.Changed);
    }
    schedule();
  });

  connection.onHover(({ textDocument, position }) => {
    const found = stateOf(textDocument.uri);
    return found === null ? null : hover(found.state, found.document, found.document.offsetAt(position));
  });

  connection.onDefinition(({ textDocument, position }) => {
    const found = stateOf(textDocument.uri);
    return found === null ? [] : definition(workspace, found.path, found.state, found.document.offsetAt(position));
  });

  connection.onCompletion(({ textDocument, position }) => {
    const found = stateOf(textDocument.uri);
    if (found === null) return [];
    return complete(found.state, found.document, found.path, found.document.offsetAt(position));
  });

  connection.onCompletionResolve((item) => {
    if (!isTsItemData(item.data)) return item;
    const state = workspace.whip(item.data.path);
    return state === undefined ? item : resolveCompletion(item, item.data, state);
  });

  connection.onDocumentFormatting(async ({ textDocument }) => {
    const document = documents.get(textDocument.uri);
    const path = pathOf(textDocument.uri);
    return document === undefined || path === null ? [] : format(document, path);
  });

  documents.listen(connection);
  connection.listen();
}
