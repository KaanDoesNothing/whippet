/**
 * Compile errors in Vite's shape (decision 0472): the fields Vite's error overlay reads (`message`, `id`, `loc`,
 * `frame`, `plugin`), filled from Whippet's diagnostics, so a broken template shows the same code frame in the
 * overlay as in the terminal.
 */
import { formatDiagnostic } from "../compiler/codeframe";
import type { Diagnostic } from "../compiler/index";

/**
 * The error a Vite hook raises for a file that does not compile, and that the overlay shows.
 *
 * @example
 * ```ts
 * if (error instanceof ViteCompileError) console.log(error.frame);
 * ```
 */
export class ViteCompileError extends Error {
  /** The absolute path of the file. */
  readonly id: string;
  readonly plugin = "whippet";
  /** Every error's code frame, as `whippet check` prints them. */
  readonly frame: string;
  /** The first error: line from 1, column from 0, as Rollup counts. */
  readonly loc: { readonly file: string; readonly line: number; readonly column: number };
  /** Every diagnostic of the file, errors and warnings. */
  readonly diagnostics: readonly Diagnostic[];

  constructor(
    message: string,
    id: string,
    frame: string,
    line: number,
    column: number,
    diagnostics: readonly Diagnostic[],
  ) {
    super(message);
    this.name = "ViteCompileError";
    this.id = id;
    this.frame = frame;
    this.loc = { file: id, line, column };
    this.diagnostics = diagnostics;
  }
}

/**
 * Builds the Vite error for `file` from its diagnostics, or returns `null` when none is an error.
 *
 * @example
 * ```ts
 * const error = viteCompileError("/app/pages/index.whip", "app/pages/index.whip", source, diagnostics);
 * if (error !== null) this.error(error);
 * ```
 */
export function viteCompileError(
  file: string,
  filename: string,
  source: string,
  diagnostics: readonly Diagnostic[],
): ViteCompileError | null {
  const errors = diagnostics.filter((d) => d.severity === "error");
  const first = errors[0];
  if (first === undefined) return null;
  const count = errors.length === 1 ? "1 error" : `${String(errors.length)} errors`;
  const frame = errors.map((d) => formatDiagnostic(d, source, filename)).join("\n\n");
  const message = `Cannot compile ${filename} (${count}): ${first.code} ${first.message}`;
  return new ViteCompileError(message, file, frame, first.span.start.line, first.span.start.column - 1, diagnostics);
}

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => `&#${String(char.charCodeAt(0))};`);

/** Reads the overlay's fields from anything thrown; Vite copies them onto the error it rethrows. */
function overlayFields(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { message: String(error), stack: "" };
  const fields: Record<string, unknown> = { message: error.message, stack: error.stack ?? "" };
  for (const key of ["id", "frame", "plugin", "loc"]) {
    const value: unknown = Reflect.get(error, key);
    if (value !== undefined) fields[key] = value;
  }
  return fields;
}

/**
 * A development page that shows `error` in Vite's error overlay, for a server render that failed, for example
 * because a template does not compile. Send it with status 500; never in production.
 *
 * @example
 * ```ts
 * try {
 *   html = await renderRoute(url);
 * } catch (error) {
 *   return new Response(overlayPage(error), { status: 500, headers: { "content-type": "text/html" } });
 * }
 * ```
 */
export function overlayPage(error: unknown, base = "/"): string {
  const fields = overlayFields(error);
  // JSON in a module script: `<` is escaped so the text cannot close the script element.
  const json = JSON.stringify(fields).replace(/</g, "\\u003c");
  const message = typeof fields.message === "string" ? fields.message : "Error";
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Error</title><script type="module" src="${base}@vite/client"></script></head>
<body>
<pre>${escapeHtml(message)}</pre>
<script type="module">
import { ErrorOverlay } from "${base}@vite/client";
document.body.appendChild(new ErrorOverlay(${json}));
</script>
</body>
</html>
`;
}
