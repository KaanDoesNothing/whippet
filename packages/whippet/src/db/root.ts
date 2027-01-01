/**
 * The folder of the project whose files are loading (decision 0876). `loadConfig` and the `whippet db` and
 * `whippet console` commands import the app's files inside {@link importInProject}, so a database defined there
 * without `root` finds its file and migrations even when the process runs elsewhere, as `bun test` in a monorepo
 * does. The name holds only while those imports run, so one project never leaks into another loaded later in the
 * same process. Internal: not exported from `whippet-lang/db`.
 */

let current: string | null = null;

/**
 * Runs `load` with `root` as the project, and forgets it afterwards.
 *
 * @example
 * ```ts
 * const module = await importInProject("/srv/app", () => import("/srv/app/whippet.config.ts"));
 * ```
 */
export async function importInProject<T>(root: string, load: () => Promise<T>): Promise<T> {
  const before = current;
  current = root;
  try {
    return await load();
  } finally {
    current = before;
  }
}

/**
 * The project whose files are loading, or `null`.
 *
 * @example
 * ```ts
 * const root = projectRoot() ?? process.cwd();
 * ```
 */
export function projectRoot(): string | null {
  return current;
}
