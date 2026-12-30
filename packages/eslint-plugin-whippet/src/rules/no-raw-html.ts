/**
 * `no-raw-html`: `@html` writes its value without escaping, so each use needs a `//` comment on the line
 * above that says why the value is safe.
 */
import { defineRule } from "./define";

/** Comments that configure ESLint explain nothing to a reader. */
const DIRECTIVE = /^\s*(?:eslint|global|exported)\b/;

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a comment explaining why each `@html` value is safe.",
      recommended: "error",
    },
    messages: {
      unexplained:
        "`@html` writes this value without escaping. Add a `//` comment on the line above that says why it is safe, or output it with `{...}`.",
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    return {
      WhipRawHtml(node) {
        const line = node.loc.start.line;
        const explained = sourceCode
          .getAllComments()
          .some(
            (comment) =>
              comment.loc !== null &&
              comment.loc !== undefined &&
              !DIRECTIVE.test(comment.value) &&
              comment.value.trim() !== "" &&
              ((comment.loc.end.line === line - 1 && comment.loc.start.line <= line - 1) ||
                (comment.range !== undefined &&
                  comment.range[0] >= node.range[0] &&
                  comment.range[1] <= node.range[1])),
          );
        if (!explained) context.report({ node, messageId: "unexplained" });
      },
    };
  },
});
