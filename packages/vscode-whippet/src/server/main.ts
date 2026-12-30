/**
 * Entry point of the language server process: VS Code starts it with Node and talks over stdio.
 */
import { fileURLToPath } from "node:url";
import { createConnection, ProposedFeatures } from "vscode-languageserver/node";
import { startServer } from "./server";

// When a project cannot resolve `whippet-lang` for its shadows, it is resolved from where the server lives: in a
// checkout of the repository that finds the workspace package.
startServer(createConnection(ProposedFeatures.all, process.stdin, process.stdout), {
  fallbackFrom: fileURLToPath(import.meta.url),
});
