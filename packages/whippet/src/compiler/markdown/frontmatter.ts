/**
 * YAML frontmatter at the top of a `.md` file, between two `---` lines (decision 0140).
 *
 * Parsing uses Bun's built-in `Bun.YAML`, so it adds no dependency. Bun's YAML errors carry no position, so the
 * failing line is found by parsing growing prefixes of the frontmatter: the first prefix that fails ends at the
 * line the parser could not get past.
 */
import type { Span } from "../diagnostics";
import { spanAt, type Line } from "../lexer";
import type { MarkdownState } from "./state";
import { report } from "./state";

/** A component made available to `::Name` directives through the frontmatter's `imports:` map (decision 0141). */
export interface ComponentImport {
  /** The name used in directives, for example `Callout`. */
  readonly name: string;
  /** The module specifier, written into the compiled module's `import` statement unchanged. */
  readonly path: string;
  readonly span: Span;
}

/** Frontmatter data, its imports, and where the Markdown body starts. */
export interface Frontmatter {
  /** The YAML mapping without its `imports:` key. Empty when the file has no frontmatter. */
  readonly data: Record<string, unknown>;
  readonly imports: readonly ComponentImport[];
  /** Index into `state.lines` of the first body line. */
  readonly bodyLine: number;
}

const FENCE = /^---[ \t]*$/;
const END = /^(?:---|\.\.\.)[ \t]*$/;
const COMPONENT_NAME = /^[A-Z][\w$]*$/;

const lineText = (state: MarkdownState, line: Line): string => state.source.slice(line.contentStart, line.end);

/** Whether `value` is a plain object, as YAML mappings are. */
export function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

/**
 * Splits off and parses the frontmatter, reporting WHIP6001 and WHIP6002 problems into `state`.
 *
 * @example
 * ```ts
 * const { data, bodyLine } = readFrontmatter(state); // for "---\ntitle: Hi\n---\n# Hi": { title: "Hi" }, 3
 * ```
 */
export function readFrontmatter(state: MarkdownState): Frontmatter {
  const { lines } = state;
  const first = lines[0];
  // Frontmatter must start on the very first line, without indentation, as in every static site generator.
  if (first?.indentWidth !== 0 || !FENCE.test(lineText(state, first))) {
    return { data: {}, imports: [], bodyLine: 0 };
  }
  const close = lines.findIndex(
    (line, index) => index > 0 && line.indentWidth === 0 && END.test(lineText(state, line)),
  );
  if (close === -1) {
    report(
      state,
      "WHIP6001",
      first.contentStart,
      first.end,
      "The frontmatter starts with `---` but is never closed.",
      "End the frontmatter with a line holding only `---`.",
    );
    return { data: {}, imports: [], bodyLine: lines.length };
  }
  const yamlLines = lines.slice(1, close);
  const parsed = parseYaml(state, yamlLines);
  // `undefined` means an error was reported; `null` is an empty frontmatter.
  if (parsed === undefined || parsed === null) return { data: {}, imports: [], bodyLine: close + 1 };
  if (!isMapping(parsed)) {
    report(
      state,
      "WHIP6001",
      first.contentStart,
      first.end,
      "The frontmatter must be a mapping of names to values.",
      "Write one `name: value` pair per line, such as `title: Hello`.",
    );
    return { data: {}, imports: [], bodyLine: close + 1 };
  }
  const { imports: rawImports, ...data } = parsed;
  const imports = rawImports === undefined ? [] : readImports(state, rawImports, yamlLines);
  return { data, imports, bodyLine: close + 1 };
}

/** The YAML value, `null` for an empty document, or `undefined` after reporting an error. */
function parseYaml(state: MarkdownState, yamlLines: readonly Line[]): unknown {
  const text = (count: number): string =>
    yamlLines
      .slice(0, count)
      .map((line) => lineSource(state, line))
      .join("\n");
  try {
    return Bun.YAML.parse(text(yamlLines.length)) ?? null;
  } catch (error) {
    const message = error instanceof Error ? error.message.replace(/^YAML Parse error:\s*/, "") : String(error);
    let failing = yamlLines.length - 1;
    for (let count = 1; count < yamlLines.length; count++) {
      try {
        Bun.YAML.parse(text(count));
      } catch {
        failing = count - 1;
        break;
      }
    }
    const line = yamlLines[failing] ?? yamlLines[0];
    // An empty frontmatter cannot fail to parse, so `line` always exists here.
    if (line !== undefined) {
      report(
        state,
        "WHIP6001",
        line.contentStart,
        line.end,
        `The frontmatter is not valid YAML: ${message}.`,
        "Check the indentation and quoting on this line; quote values that contain `: ` or start with a symbol.",
      );
    }
    return undefined;
  }
}

const lineSource = (state: MarkdownState, line: Line): string => state.source.slice(line.start, line.end);

/** The span of the YAML key `name` at or after line `from`, or of the line `from` itself. */
function keySpan(state: MarkdownState, yamlLines: readonly Line[], name: string, from: number): Span {
  // Every special character is escaped: a key such as `(` or `a(b+)+c` is text from the file, not a pattern.
  const pattern = new RegExp(`^\\s*["']?${name.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")}["']?\\s*:`);
  for (let index = from; index < yamlLines.length; index++) {
    const line = yamlLines[index];
    if (line !== undefined && pattern.test(lineSource(state, line))) {
      return spanAt(state.lines, line.contentStart, line.contentStart + name.length);
    }
  }
  const line = yamlLines[from] ?? yamlLines[0];
  return spanAt(state.lines, line?.contentStart ?? 0, line?.end ?? 0);
}

function readImports(state: MarkdownState, raw: unknown, yamlLines: readonly Line[]): ComponentImport[] {
  const importsLine = Math.max(
    0,
    yamlLines.findIndex((line) => /^imports\s*:/.test(lineSource(state, line))),
  );
  const fail = (span: Span, message: string, suggestion: string): void => {
    report(state, "WHIP6002", span.start.offset, span.end.offset, message, suggestion);
  };
  if (!isMapping(raw)) {
    fail(
      keySpan(state, yamlLines, "imports", 0),
      "`imports` must map component names to files.",
      "Write one `Name: ./path/Name.whip` pair per line, indented below `imports:`.",
    );
    return [];
  }
  const imports: ComponentImport[] = [];
  for (const [name, path] of Object.entries(raw)) {
    const span = keySpan(state, yamlLines, name, importsLine);
    if (!COMPONENT_NAME.test(name)) {
      fail(
        span,
        `\`${name}\` is not a component name.`,
        "Component names start with a capital letter, as in `Callout`.",
      );
    } else if (typeof path !== "string" || path.trim() === "") {
      fail(span, `The import \`${name}\` needs a file path.`, `Write \`${name}: ./${name}.whip\`.`);
    } else {
      imports.push({ name, path: path.trim(), span });
    }
  }
  return imports;
}
