/**
 * Conversions between Whippet's positions and diagnostics and the protocol's: Whippet counts lines and
 * columns from 1, the protocol from 0; both count UTF-16 code units.
 */
import { DiagnosticSeverity, type Diagnostic as LspDiagnostic, type Range } from "vscode-languageserver";
import type { TextDocument } from "vscode-languageserver-textdocument";
import type { Diagnostic, Span } from "./whippet";

/**
 * The protocol range of a Whippet span.
 *
 * @example
 * ```ts
 * spanToRange(diagnostic.span); // { start: { line: 0, character: 4 }, end: { line: 0, character: 9 } }
 * ```
 */
export function spanToRange(span: Span): Range {
  return {
    start: { line: span.start.line - 1, character: span.start.column - 1 },
    end: { line: span.end.line - 1, character: span.end.column - 1 },
  };
}

/**
 * The protocol range of the offsets `[start, end)` in a document.
 *
 * @example
 * ```ts
 * offsetsToRange(document, 10, 14);
 * ```
 */
export function offsetsToRange(document: TextDocument, start: number, end: number): Range {
  return { start: document.positionAt(start), end: document.positionAt(end) };
}

/**
 * The page of an error code on the docs site, such as `http://localhost:4321/errors/whip5002`. The docs build
 * puts every code at `/errors/<code in lower case>`.
 *
 * @example
 * ```ts
 * errorPage("http://localhost:4321/", "WHIP5002"); // "http://localhost:4321/errors/whip5002"
 * ```
 */
export function errorPage(docsUrl: string, code: string): string {
  return `${docsUrl.replace(/\/+$/, "")}/errors/${code.toLowerCase()}`;
}

/**
 * A Whippet diagnostic as a protocol diagnostic: the code links to its docs page, and the suggestion follows the
 * message on its own line.
 *
 * @example
 * ```ts
 * connection.sendDiagnostics({ uri, diagnostics: found.map((d) => toLspDiagnostic(d, "http://localhost:4321")) });
 * ```
 */
export function toLspDiagnostic(diagnostic: Diagnostic, docsUrl: string): LspDiagnostic {
  return {
    range: spanToRange(diagnostic.span),
    severity: diagnostic.severity === "error" ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning,
    code: diagnostic.code,
    codeDescription: { href: errorPage(docsUrl, diagnostic.code) },
    source: "whippet",
    message:
      diagnostic.suggestion === undefined ? diagnostic.message : `${diagnostic.message}\n${diagnostic.suggestion}`,
  };
}
