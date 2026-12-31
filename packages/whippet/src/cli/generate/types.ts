/**
 * The shape of a `whippet make` generator (decision 0582). The built-in kinds are generators, and a module adds
 * its own through the `make:generators` hook.
 */

/**
 * One file a generator writes, relative to the project root with `/` separators.
 *
 * @example
 * ```ts
 * const file: MakeFile = { path: "app/reports/weekly.ts", contents: "export {};\n" };
 * ```
 */
export interface MakeFile {
  readonly path: string;
  readonly contents: string;
  /** Write only when the file is missing, and never count it as a conflict (shared setup such as bunfig.toml). */
  readonly ifMissing?: boolean;
}

/**
 * What a generator receives: the name as typed, the other options (`--event x` becomes `{ event: "x" }`, a flag
 * `true`) and the project root.
 *
 * @example
 * ```ts
 * const input: MakeInput = { name: "send-welcome", options: { event: "user-registered" }, root: "/srv/app" };
 * ```
 */
export interface MakeInput {
  readonly name: string;
  readonly options: Readonly<Record<string, string | true>>;
  readonly root: string;
}

/**
 * A kind of `whippet make`. `files` returns the files to write, or a message explaining what is wrong with the
 * input (printed as a usage error). `next` returns a line telling the developer what to do after.
 *
 * @example
 * ```ts
 * const report: MakeGenerator = {
 *   kind: "report",
 *   description: "A weekly report in app/reports",
 *   files: ({ name }) => [{ path: `app/reports/${name}.ts`, contents: "export default {};\n" }],
 * };
 * ```
 */
export interface MakeGenerator {
  /** Lower-case letters and `-`: `whippet make <kind>` and `whippet make:<kind>`. */
  readonly kind: string;
  readonly description: string;
  /** How the name is written in the help, such as `<path>` or `<Name>`. Default `<name>`. */
  readonly usage?: string;
  /** The `whippet-lang/<area>` entry point the generated code imports, when it needs one. */
  readonly requires?: string;
  files(input: MakeInput): readonly MakeFile[] | string;
  next?(input: MakeInput): string | null;
}
