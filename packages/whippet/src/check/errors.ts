/**
 * Errors of `whippet check` that are the user's to fix, such as a missing config file. Kept apart from the
 * modules that import TypeScript, so the command can recognize them without loading the checker.
 */

/**
 * A problem with how `whippet check` or `whippet types` was called. The command prints its message and exits
 * with 2.
 *
 * @example
 * ```ts
 * throw new ProjectError("Cannot find the TypeScript config tsconfig.app.json.");
 * ```
 */
export class ProjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectError";
  }
}
