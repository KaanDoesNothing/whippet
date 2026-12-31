/**
 * The `autoImports` config key (decision 0445): which component folders and helper modules templates may use
 * without `@import`. Validated at startup with the project's one error format, `whippet: <key>: <problem>. <fix>.`
 */

/**
 * Named exports of one module that templates may use without importing them.
 *
 * @example
 * ```ts
 * const helpers: HelperImports = { from: "./app/utils/format", names: ["formatDate", "formatMoney"] };
 * ```
 */
export interface HelperImports {
  /** A path relative to the project root (`./app/utils/format`), or a package (`whippet-lang/i18n`). */
  readonly from: string;
  /** The exported names, each a valid identifier. */
  readonly names: readonly string[];
}

/**
 * A folder of components, with an optional prefix for their names: `{ dir: "app/ui", prefix: "Ui" }` makes
 * `app/ui/Button.whip` usable as `UiButton`. The same shape as a module's `addComponentsDir` (decision 0436).
 *
 * @example
 * ```ts
 * const folder: ComponentsFolder = { dir: "app/ui", prefix: "Ui" };
 * ```
 */
export interface ComponentsFolder {
  readonly dir: string;
  readonly prefix?: string;
}

/**
 * The `autoImports` option of `whippet.config.ts`.
 *
 * @example
 * ```ts
 * defineConfig({
 *   secret: Bun.env.WHIPPET_SECRET ?? "",
 *   autoImports: {
 *     components: ["app/components"],
 *     helpers: [{ from: "./app/utils/format", names: ["formatDate"] }],
 *   },
 * });
 * ```
 */
export interface AutoImportsOptions {
  /** Folders, relative to the project root, whose `.whip` files with PascalCase names are usable as components. */
  readonly components?: readonly (string | ComponentsFolder)[];
  /** Named exports usable as plain names in expressions. */
  readonly helpers?: readonly HelperImports[];
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

const fail = (key: string, problem: string, fix: string): never => {
  throw new TypeError(`whippet: ${key}: ${problem}. ${fix}.`);
};

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string" && item !== "");

const isFolder = (value: unknown): boolean => {
  if (typeof value === "string") return value !== "";
  if (typeof value !== "object" || value === null) return false;
  const dir: unknown = Reflect.get(value, "dir");
  const prefix: unknown = Reflect.get(value, "prefix");
  return (
    typeof dir === "string" &&
    dir !== "" &&
    (prefix === undefined || (typeof prefix === "string" && /^[A-Z][A-Za-z0-9]*$/.test(prefix)))
  );
};

/**
 * Checks the `autoImports` value of a config and returns it typed, or `null` when it is absent.
 *
 * @example
 * ```ts
 * checkAutoImports({ components: ["app/components"] }); // { components: ["app/components"] }
 * checkAutoImports({ components: "app/components" }); // throws "whippet: autoImports.components: ..."
 * ```
 */
export function checkAutoImports(value: unknown): AutoImportsOptions | null {
  if (value === undefined) return null;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail("autoImports", "must be an object", 'Write autoImports: { components: ["app/components"] }');
  }
  const components: unknown = Reflect.get(value, "components");
  if (components !== undefined && !(Array.isArray(components) && components.every(isFolder))) {
    fail("autoImports.components", "must be a list of folders", 'Write components: ["app/components"]');
  }
  const helpers: unknown = Reflect.get(value, "helpers");
  if (helpers !== undefined && !Array.isArray(helpers)) {
    fail(
      "autoImports.helpers",
      "must be a list",
      'Write helpers: [{ from: "./app/utils/format", names: ["formatDate"] }]',
    );
  }
  for (const [index, helper] of (Array.isArray(helpers) ? (helpers as unknown[]) : []).entries()) {
    const key = `autoImports.helpers[${String(index)}]`;
    const from: unknown = typeof helper === "object" && helper !== null ? Reflect.get(helper, "from") : undefined;
    const names: unknown = typeof helper === "object" && helper !== null ? Reflect.get(helper, "names") : undefined;
    if (typeof from !== "string" || from === "") {
      fail(`${key}.from`, "must name a module", 'Write from: "./app/utils/format" or a package name');
    }
    if (!isStringArray(names) || names.length === 0) {
      fail(`${key}.names`, "must list the exported names", 'Write names: ["formatDate"]');
    }
    for (const name of isStringArray(names) ? names : []) {
      if (!IDENTIFIER.test(name)) {
        fail(`${key}.names`, `${JSON.stringify(name)} is not a JavaScript name`, "Use the export's exact name");
      }
    }
  }
  // Every field was checked above; TypeScript already reads the object as the options type.
  return value;
}
