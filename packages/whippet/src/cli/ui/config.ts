/**
 * `whippet-ui.json` (decision 0662): what `whippet ui init` chose, in the shape of shadcn/ui's `components.json`,
 * so `whippet ui add` knows where components go and which stylesheet holds the theme.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isBaseColor, type BaseColor } from "../../ui/shadcn/themes";

/** The file name, next to `whippet.config.ts`. */
export const UI_CONFIG = "whippet-ui.json";

/**
 * The settings `whippet ui` reads.
 *
 * @example
 * ```ts
 * const config: UiConfig = { style: "new-york", css: "app/tailwind.css", baseColor: "neutral", ui: "app/components/ui", registry: null };
 * ```
 */
export interface UiConfig {
  readonly style: "new-york";
  /** The Tailwind input that holds the theme, relative to the project. */
  readonly css: string;
  readonly baseColor: BaseColor;
  /** Where components are copied, relative to the project. */
  readonly ui: string;
  /** The registry `add` and `list` read when `--registry` is not given; `null` is the built-in one. */
  readonly registry: string | null;
}

/** The settings of a project that has not run `whippet ui init`. */
export const DEFAULT_UI_CONFIG: UiConfig = {
  style: "new-york",
  css: "app/tailwind.css",
  baseColor: "neutral",
  ui: "app/components/ui",
  registry: null,
};

/** A project path from the file: relative, `/` separated, without `..`. */
function projectPath(value: unknown, fallback: string): string {
  if (typeof value !== "string" || value === "") return fallback;
  const clean = value.replace(/^\.\//, "");
  return clean.startsWith("/") || /^[A-Za-z]:/.test(clean) || clean.split("/").includes("..") ? fallback : clean;
}

/**
 * Reads `whippet-ui.json` in `root`, or the defaults without it. Throws with a plain message when it is not JSON.
 *
 * @example
 * ```ts
 * readUiConfig(process.cwd()).ui; // "app/components/ui"
 * ```
 */
export function readUiConfig(root: string): UiConfig {
  const path = join(root, UI_CONFIG);
  if (!existsSync(path)) return DEFAULT_UI_CONFIG;
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`${UI_CONFIG} is not valid JSON. Fix it, or delete it and run whippet ui init.`);
  }
  const tailwind: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "tailwind") : null;
  const aliases: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "aliases") : null;
  const read = (from: unknown, key: string): unknown =>
    typeof from === "object" && from !== null ? Reflect.get(from, key) : undefined;
  const base = read(tailwind, "baseColor");
  const registry = read(value, "registry");
  return {
    style: "new-york",
    css: projectPath(read(tailwind, "css"), DEFAULT_UI_CONFIG.css),
    baseColor: typeof base === "string" && isBaseColor(base) ? base : DEFAULT_UI_CONFIG.baseColor,
    ui: projectPath(read(aliases, "ui"), DEFAULT_UI_CONFIG.ui),
    registry: typeof registry === "string" && registry !== "" ? registry : null,
  };
}

/**
 * The text of `whippet-ui.json` for `config`, with the fields `components.json` has, so the file reads the same.
 *
 * @example
 * ```ts
 * writeFileSync("whippet-ui.json", uiConfigText(DEFAULT_UI_CONFIG));
 * ```
 */
export function uiConfigText(config: UiConfig): string {
  const value = {
    $schema: "https://ui.shadcn.com/schema.json",
    style: config.style,
    rsc: false,
    tsx: false,
    tailwind: { config: "", css: config.css, baseColor: config.baseColor, cssVariables: true },
    iconLibrary: "lucide",
    // `cn` comes from the package; the folders are where `whippet ui add` writes.
    aliases: { utils: "whippet-lang/ui", components: config.ui.replace(/\/ui$/, ""), ui: config.ui },
    ...(config.registry === null ? {} : { registry: config.registry }),
  };
  return `${JSON.stringify(value, null, 2)}\n`;
}
