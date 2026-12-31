/**
 * Diagnostics shared by every compiler stage.
 *
 * Positions are 1-based lines and 1-based columns counted in UTF-16 code units, which is what editors and
 * TypeScript source maps use. `offset` is the 0-based UTF-16 index into the source text.
 */

/**
 * A point in a `.whip` source file.
 *
 * @example
 * ```ts
 * const { line, column }: Position = diagnostic.span.start;
 * console.log(`${filename}:${line}:${column}`);
 * ```
 */
export interface Position {
  readonly offset: number;
  readonly line: number;
  readonly column: number;
}

/**
 * A half-open range `[start, end)` in a `.whip` source file.
 *
 * @example
 * ```ts
 * const span: Span = diagnostic.span;
 * source.slice(span.start.offset, span.end.offset); // the text the diagnostic points at
 * ```
 */
export interface Span {
  readonly start: Position;
  readonly end: Position;
}

export type Severity = "error" | "warning";

/**
 * One problem found while compiling.
 *
 * @example
 * ```ts
 * const d: Diagnostic = {
 *   code: "WHIP1001",
 *   severity: "error",
 *   message: "Tabs are not allowed for indentation.",
 *   span,
 *   suggestion: "Indent with two spaces.",
 * };
 * ```
 */
export interface Diagnostic {
  /** Stable code such as `WHIP1001`. Each code has a docs page, `/errors/whip1001` (`apps/docs/lib/errors.ts`). */
  readonly code: DiagnosticCode;
  readonly severity: Severity;
  readonly message: string;
  readonly span: Span;
  readonly suggestion?: string;
}

/**
 * Every diagnostic code the compiler can emit, with a short title used by docs and tests.
 * Ranges: 1xxx lexing and layout, 2xxx parsing, 3xxx analysis and semantics, 4xxx security, 5xxx type errors
 * found by `whippet check`, 6xxx Markdown files, 9xxx not yet built.
 * Codes are never reused once published; add new ones at the end of their range.
 */
export const DIAGNOSTIC_CODES = {
  WHIP1001: "Tab used for indentation",
  WHIP1002: "Indentation is not a multiple of two spaces",
  WHIP1003: "Unexpected indentation",
  WHIP1004: "Unclosed bracket or string",
  WHIP2001: "Unknown directive",
  WHIP2002: "Section out of order or repeated",
  WHIP2003: "Invalid element or component name",
  WHIP2004: "Invalid attribute",
  WHIP2005: "Invalid TypeScript expression",
  WHIP2006: "Invalid @for loop",
  WHIP2007: "Branch without a matching parent",
  WHIP2008: "Invalid declaration",
  WHIP2009: "Invalid import",
  WHIP2010: "Expected content",
  WHIP2011: "Unexpected content",
  WHIP3001: "Duplicate attribute",
  WHIP3002: "Missing @match case",
  WHIP3003: "Unknown slot",
  WHIP3004: "Content inside a void element",
  WHIP3005: "@route outside pages",
  WHIP3006: "Invalid stylesheet",
  WHIP3007: "Stylesheet preprocessor not available",
  WHIP3008: "Missing key in a live component's @for",
  WHIP3009: "Server state changed outside an action",
  WHIP3010: "Imported function called in browser code",
  WHIP3011: "Binding without a schema",
  WHIP3012: "Unknown action",
  WHIP3013: "Name not available here",
  WHIP3014: "@server in a page with @route",
  WHIP3015: "Client state in code that runs on the server",
  WHIP3016: "Client text without its own element",
  WHIP3017: "Unknown transition",
  WHIP3018: "Transition not allowed here",
  WHIP3019: "Invalid transition value",
  WHIP3020: "Unknown icon",
  WHIP3021: "Icon name not written as text",
  WHIP3025: "Invalid fetch line",
  WHIP3026: "Server-only content in a client-rendered block",
  WHIP3030: "Unknown emoji",
  WHIP3031: "class: attribute instead of a conditional class",
  WHIP3032: "@await in a live component",
  WHIP3033: "Invalid children: line",
  WHIP4001: "Dynamic value in script, style or event attribute",
  WHIP4002: "Interpolation inside @style",
  WHIP5001: "Type error",
  WHIP5002: "Unknown prop",
  WHIP5003: "Missing required prop",
  WHIP5004: "Live component inside a live component",
  WHIP5005: "Store line naming something that is not a store",
  WHIP5006: "Custom transition that is not a defineTransition result",
  WHIP5007: "Content that is not a part of its component",
  WHIP6001: "Invalid frontmatter",
  WHIP6002: "Invalid component import in frontmatter",
  WHIP6003: "Invalid component directive",
  WHIP6004: "Component not imported",
  WHIP6005: "Attribute not allowed in a directive",
  WHIP6006: "Code highlighter failed",
  WHIP6007: "Unsafe URL in a link or image",
  WHIP6008: "Expression not allowed here in a @markdown block",
  WHIP6009: "Unknown emoji shortcode",
  WHIP9001: "Feature not available yet",
} as const;

/**
 * A stable diagnostic code, such as `WHIP1001`. Each one has a page under `/errors` in the docs.
 *
 * @example
 * ```ts
 * const tabs: DiagnosticCode = "WHIP1001";
 * ```
 */
export type DiagnosticCode = keyof typeof DIAGNOSTIC_CODES;
