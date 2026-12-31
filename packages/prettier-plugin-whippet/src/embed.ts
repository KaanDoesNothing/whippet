/**
 * Formats the TypeScript embedded in a `.whip` file with Prettier's own TypeScript support, through the
 * `textToDoc` function Prettier hands to a plugin's `embed` (decision 0072). Each piece of code is formatted on
 * its own; when Prettier fails or its output does not fit where the code lives, the code stays as written.
 */
import type { Doc, Options } from "prettier";
import { builders, printer } from "prettier/doc";
import type { ast } from "whippet-lang/compiler";
import { hasComment, joinStatements, oneLine, unwrap } from "./snippets";
import { eachCode, type Role } from "./walk";

/** Prettier's `textToDoc`, which parses and prints code with another of its parsers. */
export type TextToDoc = (text: string, options: Options) => Promise<Doc>;

/** Width used for code that must stay on one line, so Prettier only breaks it where it always would. */
const UNLIMITED = 100_000;
/** An action body is indented by two levels under `@server`. */
const BODY_INDENT = 4;

function render(doc: Doc, printWidth: number): string {
  return printer.printDocToString(doc, { printWidth, tabWidth: 2, useTabs: false }).formatted;
}

/**
 * Whether Prettier prints its own output of code with comments unchanged. Around comments it does not always
 * settle on its first pass (`x = (// note\na + 1) % n` moves the comment, and only the next pass joins
 * `(a + 1) % n`), and `whippet fmt` must give the same text when run again, so such code stays as written
 * (decision 0790).
 */
async function settles(
  code: string,
  output: string,
  textToDoc: TextToDoc,
  options: Options,
  print: (doc: Doc) => string,
): Promise<boolean> {
  return !hasComment(code) || print(await textToDoc(output, options)) === output;
}

async function formatOne(code: ast.Code, role: Role, textToDoc: TextToDoc, printWidth: number): Promise<string | null> {
  const text = code.code;
  switch (role) {
    case "expression":
    case "quoted": {
      if (hasComment(text)) return null;
      const doc = await textToDoc(text, { parser: "__ts_expression", singleQuote: role === "quoted" });
      return oneLine(render(doc, UNLIMITED));
    }
    case "pattern": {
      if (hasComment(text)) return null;
      const doc = await textToDoc(`for (const ${text} of x);`, { parser: "typescript", semi: true });
      return unwrap(render(doc, UNLIMITED), "for (const ", " of x);");
    }
    case "import": {
      if (hasComment(text)) return null;
      // The `@` in front takes one column.
      const output = render(await textToDoc(text, { parser: "typescript", semi: false }), printWidth - 1).trim();
      return output.startsWith("import") && !output.includes("\n\n") ? output : null;
    }
    case "body": {
      // `semi: false` matches how actions are written; Prettier guards lines that need a leading `;`.
      const options: Options = { parser: "typescript", semi: false };
      const pad = " ".repeat(BODY_INDENT);
      // `align` indents every line Prettier breaks, but not lines inside template literals, which are content.
      const print = (doc: Doc): string => render([pad, builders.align(BODY_INDENT, doc)], printWidth).trimEnd();
      const output = print(await textToDoc(text, options));
      if (output.trim() === "") return null;
      return (await settles(text, output, textToDoc, options, print)) ? output : null;
    }
    // Handlers keep their document too, so `formatCode` formats them itself.
    case "handler":
    case "verbatim":
      return null;
  }
}

/**
 * Embedded code formatted by Prettier, ready for the printer.
 *
 * @example
 * ```ts
 * const { formatted, statements } = await formatCode(file, textToDoc, 120);
 * printFile(file, source, { printWidth: 120, formatted, statements });
 * ```
 */
export interface FormattedFile {
  /** Code that stays on its line, or a block (imports, action bodies) that carries its own indentation. */
  readonly formatted: Map<ast.Code, string>;
  /** Every `on:` handler Prettier could parse, as a document of its statements (decision 0590). */
  readonly statements: Map<ast.Code, Doc>;
}

/**
 * Formats every piece of embedded code in a file. Code missing from the result is printed as written.
 *
 * @example
 * ```ts
 * // Inside a printer's embed: return async (textToDoc) => { const { formatted } = await formatCode(file, textToDoc, 120); … }
 * ```
 */
export async function formatCode(file: ast.File, textToDoc: TextToDoc, printWidth: number): Promise<FormattedFile> {
  const jobs: [ast.Code, Role][] = [];
  eachCode(file, (code, role) => {
    if (role !== "verbatim") jobs.push([code, role]);
  });
  const formatted = new Map<ast.Code, string>();
  const statements = new Map<ast.Code, Doc>();
  for (const [code, role] of jobs) {
    try {
      if (role === "handler") {
        // One document serves both layouts: joined on the attribute's line, or a block under it. Comments are
        // safe in a block, where Prettier keeps them on their own lines.
        const options: Options = { parser: "typescript", semi: true };
        const doc = await textToDoc(code.code, options);
        // The block is laid out later, one level under its attribute; the check uses the full width.
        const print = (printed: Doc): string => render(printed, printWidth);
        if (!(await settles(code.code, print(doc), textToDoc, options, print))) continue;
        statements.set(code, doc);
        if (hasComment(code.code)) continue;
        const joined = joinStatements(render(doc, UNLIMITED), code.code.includes("`"));
        if (joined !== null) formatted.set(code, joined);
        continue;
      }
      const result = await formatOne(code, role, textToDoc, printWidth);
      if (result !== null) formatted.set(code, result);
    } catch {
      // Prettier could not parse this code in isolation; printing it as written is always correct.
    }
  }
  return { formatted, statements };
}
