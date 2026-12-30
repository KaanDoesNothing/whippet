/**
 * The examples on each ESLint rule page, run through ESLint with `eslint-plugin-whippet` while the site is built
 * (decision 0335). Every rule has `src/samples/lint/<rule>.invalid.whip`, which must be reported by that rule, and
 * `<rule>.valid.whip`, which must not be. A rule without both files, or an example ESLint disagrees with, fails the
 * build; the messages the page shows are the ones ESLint printed.
 */
import { Linter } from "eslint";
import whippet from "eslint-plugin-whippet";
import { join } from "node:path";
import { DOCS_ROOT } from "./paths";

/** One rule's examples, as the rule page shows them. */
export interface LintExample {
  /** Sample names for the `Sample` component, such as `lint/img-has-alt.invalid`. */
  readonly invalid: string;
  readonly valid: string;
  /** What the rule reported on the invalid example: `line:column message`, one per report. */
  readonly reports: readonly string[];
}

const SAMPLES = join(DOCS_ROOT, "src/samples/lint");

/** Runs only `rule` over `source`, after the recommended config, and returns its reports. */
function lint(linter: Linter, rule: string, source: string, filename: string): Linter.LintMessage[] {
  const config: Linter.Config[] = [
    ...whippet.configs.recommended,
    // Every other rule off, so an example shows exactly what its own rule says.
    { files: ["**/*.whip"], rules: { ...offRules(), [`whippet/${rule}`]: "error" } },
  ];
  return linter.verify(source, config, { filename });
}

function offRules(): Linter.RulesRecord {
  return Object.fromEntries(Object.keys(whippet.rules).map((name) => [`whippet/${name}`, "off"]));
}

/**
 * Lints every rule's examples and returns them by rule name. Throws, naming each problem, when an example is
 * missing, when the invalid example is not reported, or when the valid one is.
 *
 * @example
 * const examples = await lintExamples();
 * examples.get("img-has-alt")?.reports; // ["1:1 Add an `alt` ..."]
 */
export async function lintExamples(): Promise<Map<string, LintExample>> {
  const linter = new Linter({ configType: "flat" });
  const examples = new Map<string, LintExample>();
  const problems: string[] = [];
  for (const rule of Object.keys(whippet.rules)) {
    const files = { invalid: `${rule}.invalid.whip`, valid: `${rule}.valid.whip` };
    const read = async (file: string) => {
      const handle = Bun.file(join(SAMPLES, file));
      return (await handle.exists()) ? handle.text() : null;
    };
    const [invalid, valid] = await Promise.all([read(files.invalid), read(files.valid)]);
    if (invalid === null || valid === null) {
      problems.push(`${rule}: needs src/samples/lint/${files.invalid} and ${files.valid}`);
      continue;
    }
    const reported = lint(linter, rule, invalid, files.invalid);
    const fatal = reported.filter((message) => message.ruleId === null);
    const own = reported.filter((message) => message.ruleId === `whippet/${rule}`);
    if (fatal.length > 0) problems.push(`${files.invalid}: ESLint could not parse it: ${fatal[0]?.message ?? ""}`);
    if (own.length === 0) problems.push(`${files.invalid}: whippet/${rule} reported nothing`);
    const wrong = lint(linter, rule, valid, files.valid);
    if (wrong.length > 0) {
      problems.push(`${files.valid}: expected nothing, ESLint reported ${wrong.map((m) => m.message).join("; ")}`);
    }
    examples.set(rule, {
      invalid: `lint/${rule}.invalid`,
      valid: `lint/${rule}.valid`,
      reports: own.map((message) => `${String(message.line)}:${String(message.column)} ${message.message}`),
    });
  }
  if (problems.length > 0) throw new Error(`ESLint rule examples disagree with the plugin:\n${problems.join("\n")}`);
  return examples;
}
