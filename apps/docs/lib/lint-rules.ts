/**
 * The ESLint rule table and rule pages are generated from `eslint-plugin-whippet`'s own rule metadata, as the
 * brief asks ("rule tables from rule metadata"), so the docs cannot drift from the plugin.
 *
 * While the plugin is being built its entry point may not exist yet. Then {@link loadLintRules} returns `null`
 * and the ESLint page says so instead of showing a hand-written table. Once the entry point exists, anything
 * wrong with it stops the build.
 */

/** How a rule is set in the plugin's `recommended` config. */
export type RecommendedLevel = "error" | "warn" | "off";

/** What `--fix` or the editor can do about a report. */
export type FixKind = "fix" | "suggestion" | "none";

/** One rule, as the docs show it. */
export interface LintRuleDoc {
  /** Rule name without the plugin prefix, for example `no-raw-html`. */
  readonly name: string;
  /** `meta.docs.description`, as written. */
  readonly description: string;
  /** The description as HTML, with `backticked` words in `<code>`. */
  readonly descriptionHtml: string;
  readonly recommended: RecommendedLevel;
  readonly fix: FixKind;
  /** `meta.type`: `problem`, `suggestion` or `layout`, when the rule sets it. */
  readonly type: string | null;
  /** The texts of `meta.messages` as HTML, like `descriptionHtml`: what the rule says when it reports. */
  readonly messagesHtml: readonly string[];
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Escapes plain text for HTML and turns Markdown-style `code` spans into `<code>` elements, the way rule
 * descriptions and messages are written.
 *
 * @example
 * inlineCodeHtml("Require `alt` on <img>"); // "Require <code>alt</code> on &lt;img&gt;"
 */
export function inlineCodeHtml(text: string): string {
  const escaped = text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
  return escaped.replace(/`([^`]+)`/g, "<code>$1</code>");
}

const PACKAGE = "eslint-plugin-whippet";
/** Rule ids in configs carry the plugin's namespace, `whippet/no-raw-html`. */
const NAMESPACE = "whippet/";

type Data = Readonly<Record<string, unknown>>;

function isData(value: unknown): value is Data {
  return typeof value === "object" && value !== null;
}

/** Reads a property of an unknown value, or `undefined` when the value is not an object. */
function field(value: unknown, key: string): unknown {
  return isData(value) ? value[key] : undefined;
}

/** The severity of an ESLint rule setting: `"error"`, `2`, `["warn", options]` and so on. */
function severity(setting: unknown): RecommendedLevel {
  const level = Array.isArray(setting) ? (setting as unknown[])[0] : setting; // `isArray` narrows to any[].
  if (level === "error" || level === 2) return "error";
  if (level === "warn" || level === 1) return "warn";
  return "off";
}

/** Rule levels set by `configs.recommended`, which may be one flat config object or an array of them. */
function recommendedLevels(configs: unknown): Map<string, RecommendedLevel> {
  const levels = new Map<string, RecommendedLevel>();
  const recommended = field(configs, "recommended");
  const list: unknown[] = Array.isArray(recommended) ? recommended : [recommended];
  for (const config of list) {
    const rules = field(config, "rules");
    if (!isData(rules)) continue;
    for (const [id, setting] of Object.entries(rules)) {
      if (id.startsWith(NAMESPACE)) levels.set(id.slice(NAMESPACE.length), severity(setting));
    }
  }
  return levels;
}

/**
 * Turns a loaded plugin module into rule docs, sorted by name. Throws when the plugin does not have the shape
 * ESLint expects, naming the rule, so a broken plugin fails the docs build instead of producing an empty table.
 *
 * @example
 * ruleDocs({
 *   rules: { "img-has-alt": { meta: { docs: { description: "An img without alt" } } } },
 *   configs: { recommended: [{ rules: { "whippet/img-has-alt": "error" } }] },
 * });
 * // [{ name: "img-has-alt", description: "An img without alt", recommended: "error", fix: "none", ... }]
 */
export function ruleDocs(plugin: unknown): LintRuleDoc[] {
  const rules = field(plugin, "rules");
  if (!isData(rules)) throw new Error(`${PACKAGE} exports no \`rules\` object`);
  if (field(plugin, "configs") === undefined || field(field(plugin, "configs"), "recommended") === undefined) {
    throw new Error(`${PACKAGE} exports no \`configs.recommended\``);
  }
  const levels = recommendedLevels(field(plugin, "configs"));

  return Object.entries(rules)
    .map(([name, rule]): LintRuleDoc => {
      const meta = field(rule, "meta");
      const description = field(field(meta, "docs"), "description");
      if (typeof description !== "string" || description === "") {
        throw new Error(`${PACKAGE}: rule ${name} has no meta.docs.description`);
      }
      const fixable = field(meta, "fixable");
      const type = field(meta, "type");
      const messages = field(meta, "messages");
      return {
        name,
        description,
        descriptionHtml: inlineCodeHtml(description),
        messagesHtml: isData(messages)
          ? Object.values(messages)
              .filter((text) => typeof text === "string")
              .map(inlineCodeHtml)
          : [],
        recommended: levels.get(name) ?? "off",
        fix:
          fixable === "code" || fixable === "whitespace"
            ? "fix"
            : field(meta, "hasSuggestions") === true
              ? "suggestion"
              : "none",
        type: typeof type === "string" ? type : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The plugin's entry point, or `null` while it does not exist yet. */
function resolvePlugin(from: string): string | null {
  try {
    return Bun.resolveSync(PACKAGE, from);
  } catch {
    return null;
  }
}

/**
 * Loads the rules of `eslint-plugin-whippet`, or returns `null` when the plugin has no entry point yet.
 *
 * @example
 * const rules = await loadLintRules(import.meta.dir);
 * if (rules === null) console.log("ESLint plugin not built yet");
 */
export async function loadLintRules(from: string): Promise<LintRuleDoc[] | null> {
  const entry = resolvePlugin(from);
  if (entry === null) return null;
  const module: unknown = await import(entry);
  // An ES module plugin is the default export; a CommonJS one is the module itself.
  return ruleDocs(field(module, "default") ?? module);
}
