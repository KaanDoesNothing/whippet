/**
 * The only module that talks to `oxc-parser`. It checks that a piece of embedded TypeScript is valid
 * for its role (an expression, statements, a type, parameters, a binding pattern or an import) and
 * reports problems as offsets into that piece, which the parser maps back to the `.whip` file.
 *
 * Each piece is wrapped in a little scaffold so oxc parses it in the right grammar. The scaffold ends
 * with a line break before its closing token, so a trailing `//` comment cannot swallow it.
 */
import { parseSync } from "oxc-parser";
import type { Program } from "oxc-parser";

/** The grammatical role of a piece of embedded TypeScript. */
export type CodeKind = "expression" | "statements" | "type" | "params" | "pattern";

/** A problem inside a piece of code; `start` and `end` are offsets into that piece. */
export interface TsProblem {
  readonly message: string;
  readonly start: number;
  readonly end: number;
  readonly help: string | null;
}

const SCAFFOLD: Readonly<Record<CodeKind, readonly [string, string]>> = {
  expression: ["(", "\n)"],
  statements: ["async function __whip() {\n", "\n}"],
  type: ["type __Whip = ", "\n;"],
  params: ["function __whip(", "\n) {}"],
  pattern: ["for (const ", "\n of []);"],
};

const EXPECTED: Readonly<Record<CodeKind, string>> = {
  expression: "Expected a single expression.",
  statements: "Expected statements.",
  type: "Expected a single type.",
  params: "Expected a parameter list.",
  pattern: "Expected a name or a destructuring pattern.",
};

function run(source: string): { program: Program | null; problems: TsProblem[] } {
  try {
    const result = parseSync("whip.ts", source, { lang: "ts", sourceType: "module" });
    const problems = result.errors.map((error) => {
      const label = error.labels[0];
      return {
        message: error.message,
        start: label?.start ?? 0,
        end: label?.end ?? source.length,
        help: error.helpMessage,
      };
    });
    return { program: result.program, problems };
  } catch (error) {
    // oxc is native code; if it ever fails, report it at the piece instead of crashing the compiler.
    const message = error instanceof Error ? error.message : String(error);
    return { program: null, problems: [{ message, start: 0, end: source.length, help: null }] };
  }
}

/**
 * Checks one piece of TypeScript in the given role. Returns the first problem only: later ones are
 * usually consequences of the first.
 *
 * @example
 * ```ts
 * checkCode("a +", "expression"); // [{ message: "Unexpected token", start: 3, end: 4, help: null }]
 * checkCode("user.name", "expression"); // []
 * ```
 */
export function checkCode(code: string, kind: CodeKind): TsProblem[] {
  const [prefix, suffix] = SCAFFOLD[kind];
  const wrapped = prefix + code + suffix;
  const { program, problems } = run(wrapped);
  const clamp = (offset: number): number => Math.min(Math.max(offset - prefix.length, 0), code.length);
  const first = problems[0];
  if (first !== undefined) {
    return [{ message: first.message, start: clamp(first.start), end: clamp(first.end), help: first.help }];
  }
  if (program === null || !fillsScaffold(program, kind, wrapped.length)) {
    return [{ message: EXPECTED[kind], start: 0, end: code.length, help: null }];
  }
  return [];
}

/** True when the program is exactly the scaffold, so the code did not close it early and add more. */
function fillsScaffold(program: Program, kind: CodeKind, length: number): boolean {
  const statement = program.body[0];
  if (program.body.length !== 1 || statement === undefined) return false;
  if (statement.start !== 0 || statement.end !== length) return false;
  if (kind !== "expression") return true;
  return (
    statement.type === "ExpressionStatement" &&
    statement.expression.type === "ParenthesizedExpression" &&
    statement.expression.end === length
  );
}

/** What the compiler needs to know about an `@import` statement. */
export interface ImportInfo {
  /** The module specifier as written, without quotes. */
  readonly source: string;
  readonly typeOnly: boolean;
}

/**
 * Parses one ES import statement.
 *
 * @example
 * ```ts
 * parseImport('import type { User } from "../db"').info; // { source: "../db", typeOnly: true }
 * ```
 */
export function parseImport(code: string): { info: ImportInfo | null; problems: TsProblem[] } {
  const { program, problems } = run(code);
  const first = problems[0];
  if (first !== undefined) return { info: null, problems: [first] };
  const statement = program?.body[0];
  if (program?.body.length !== 1 || statement?.type !== "ImportDeclaration") {
    const problem = { message: "Expected one import statement.", start: 0, end: code.length, help: null };
    return { info: null, problems: [problem] };
  }
  return {
    info: { source: statement.source.value, typeOnly: statement.importKind === "type" },
    problems: [],
  };
}
