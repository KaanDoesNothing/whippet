/**
 * The ESLint rule examples for the rule pages, linted once per process. ESLint is imported from the sources at
 * runtime rather than bundled into `dist/server.js`: the pages only need it while they are prerendered.
 */
import { importFromDocs } from "./paths";

const { lintExamples } = await importFromDocs<typeof import("./lint-examples")>("lib/lint-examples.ts");

/**
 * Every rule's examples, checked by ESLint; an example the plugin disagrees with throws here.
 *
 * @example
 * examples.get("img-has-alt")?.invalid; // "lint/img-has-alt.invalid"
 */
export const examples = await lintExamples();
