/**
 * `whippet ui init` (decision 0662): sets a project up for the shadcn/ui port. It writes the theme into the
 * Tailwind input, turns on `tailwind` and `colorMode` in `whippet.config.ts` when they are off, and writes
 * `whippet-ui.json`. Every change is printed; existing files are only added to, never replaced.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { themeCss, type BaseColor } from "../../ui/shadcn/themes";
import { UI_CONFIG, uiConfigText, type UiConfig } from "./config";

/** The imports that make a Tailwind input a shadcn/ui theme (decision 0653). */
export const THEME_IMPORTS = '@import "whippet-lang/ui/shadcn/theme.css";\n@import "whippet-lang/ui/shadcn/kit.css";\n';

/**
 * The part of the stylesheet that belongs to the app: the dark variant, the theme's variables and the base styles.
 *
 * @example
 * ```ts
 * themeBlock("zinc"); // "@custom-variant dark ...:root { --radius: 0.625rem; ..."
 * ```
 */
export function themeBlock(base: BaseColor): string {
  return `
/* The color mode (colorMode in whippet.config.ts) puts \`dark\` on <html>. */
@custom-variant dark (&:where(.dark, .dark *));

/* The shadcn/ui theme, base color ${base}. Replace these variables with any theme from ui.shadcn.com/themes. */
${themeCss(base)}
@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
`;
}

/**
 * The whole Tailwind input for a project that has none.
 *
 * @example
 * ```ts
 * writeFileSync("app/tailwind.css", stylesheet("neutral"));
 * ```
 */
export function stylesheet(base: BaseColor): string {
  return `@import "tailwindcss";\n${THEME_IMPORTS}${themeBlock(base)}`;
}

/**
 * What to do to an existing Tailwind input: `null` when it has the theme already, the new text, or a message.
 *
 * @example
 * ```ts
 * addTheme('@import "tailwindcss";\n', "neutral"); // { text: '@import "tailwindcss";\n@import ...' }
 * ```
 */
export function addTheme(source: string, base: BaseColor): { readonly text: string } | string | null {
  if (source.includes("whippet-lang/ui/shadcn/theme.css")) return null;
  const line = /^@import\s+["']tailwindcss["'][^;\n]*;?[^\n]*\n?/m.exec(source);
  if (line === null) return 'it has no @import "tailwindcss" line to put the theme after.';
  const at = line.index + line[0].length;
  const head = `${source.slice(0, at)}${line[0].endsWith("\n") ? "" : "\n"}`;
  return { text: `${head}${THEME_IMPORTS}${source.slice(at)}${source.endsWith("\n") ? "" : "\n"}${themeBlock(base)}` };
}

/**
 * The Tailwind input named in a config's source, `true` for `tailwind: true`, or `null` without the option.
 *
 * @example
 * ```ts
 * tailwindInput('defineConfig({ tailwind: { input: "app/styles.css" } })'); // "app/styles.css"
 * ```
 */
export function tailwindInput(config: string): string | true | null {
  const input = /\btailwind\s*:\s*\{[^}]*\binput\s*:\s*["'`]([^"'`]+)["'`]/.exec(config);
  if (input?.[1] !== undefined) return input[1];
  return /\btailwind\s*:/.test(config) ? true : null;
}

/**
 * Turns on `tailwind` (with `css` as its input) and `colorMode` in a config's source, when it can do so safely:
 * one `defineConfig({`, and `tailwind` either missing or `true`. Returns the new text and what changed, or the
 * lines to add by hand.
 *
 * @example
 * ```ts
 * enableOptions('export default defineConfig({ secret: "x" });', "app/tailwind.css");
 * // { text: 'export default defineConfig({\n  tailwind: { input: "app/tailwind.css" },\n  colorMode: true, secret: "x" });', changes: [...] }
 * ```
 */
export function enableOptions(
  config: string,
  css: string,
): { readonly text: string; readonly changes: readonly string[] } | { readonly manual: readonly string[] } {
  const wanted: string[] = [];
  let text = config;
  const changes: string[] = [];
  const current = tailwindInput(config);
  if (current === true && /\btailwind\s*:\s*true\b/.test(text)) {
    text = text.replace(/\btailwind\s*:\s*true\b/, `tailwind: { input: ${JSON.stringify(css)} }`);
    changes.push(`tailwind: { input: ${JSON.stringify(css)} }`);
  } else if (current === true) {
    return { manual: [`tailwind: { input: ${JSON.stringify(css)} }`] };
  } else if (current === null) wanted.push(`tailwind: { input: ${JSON.stringify(css)} },`);
  if (!/\bcolorMode\s*:/.test(config)) wanted.push("colorMode: true,");
  if (wanted.length === 0) return { text, changes };
  const opens = [...text.matchAll(/defineConfig\(\s*\{/g)];
  const open = opens[0];
  if (opens.length !== 1 || open === undefined) return { manual: wanted };
  const at = open.index + open[0].length;
  text = `${text.slice(0, at)}\n${wanted.map((line) => `  ${line}`).join("\n")}${text.slice(at)}`;
  return { text, changes: [...changes, ...wanted.map((line) => line.replace(/,$/, ""))] };
}

/** The packages Tailwind needs that the project's package.json does not list. */
function missingPackages(root: string): string[] {
  const path = join(root, "package.json");
  if (!existsSync(path)) return [];
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return [];
  }
  const listed = new Set<string>();
  for (const key of ["dependencies", "devDependencies"]) {
    const group: unknown = typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, key) : null;
    if (typeof group === "object" && group !== null) for (const name of Object.keys(group)) listed.add(name);
  }
  return ["tailwindcss", "@tailwindcss/postcss", "postcss"].filter((name) => !listed.has(name));
}

/** What `init` prints and returns. */
interface InitIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/**
 * Runs `whippet ui init` in `root` with the chosen settings: 0 when everything is set up, 1 when a file could not
 * be changed (the message says what to add by hand).
 *
 * @example
 * ```ts
 * await initProject("/srv/app", { ...DEFAULT_UI_CONFIG, baseColor: "zinc" }, false, io);
 * ```
 */
export function initProject(root: string, wanted: UiConfig, force: boolean, io: InitIo): number {
  let code = 0;
  const say = (text: string): void => {
    io.stdout(`whippet ui: ${text}`);
  };
  const configPath = join(root, "whippet.config.ts");
  let css = wanted.css;
  if (existsSync(configPath)) {
    const source = readFileSync(configPath, "utf8");
    const named = tailwindInput(source);
    if (typeof named === "string") css = named.replace(/^\.\//, "");
    const edit = enableOptions(source, css);
    if ("manual" in edit) {
      io.stderr(
        `whippet ui: add to defineConfig in whippet.config.ts:\n${edit.manual.map((line) => `  ${line}`).join("\n")}`,
      );
      code = 1;
    } else if (edit.changes.length > 0) {
      writeFileSync(configPath, edit.text);
      for (const change of edit.changes) say(`whippet.config.ts: set ${change}`);
    }
  } else {
    io.stderr(
      `whippet ui: no whippet.config.ts; add tailwind: { input: ${JSON.stringify(css)} } and colorMode: true to your config.`,
    );
    code = 1;
  }

  const cssPath = join(root, css);
  if (!existsSync(cssPath)) {
    mkdirSync(dirname(cssPath), { recursive: true });
    writeFileSync(cssPath, stylesheet(wanted.baseColor));
    say(`created ${css} with the ${wanted.baseColor} theme`);
  } else {
    const result = addTheme(readFileSync(cssPath, "utf8"), wanted.baseColor);
    if (result === null) say(`${css} already has the theme`);
    else if (typeof result === "string") {
      io.stderr(`whippet ui: ${css}: ${result} Add these lines after it:\n${THEME_IMPORTS}`);
      code = 1;
    } else {
      writeFileSync(cssPath, result.text);
      say(`added the ${wanted.baseColor} theme to ${css}`);
    }
  }

  const uiPath = join(root, UI_CONFIG);
  const config = { ...wanted, css };
  if (existsSync(uiPath) && !force) say(`${UI_CONFIG} exists; kept it (--force replaces it)`);
  else {
    const replaced = existsSync(uiPath);
    writeFileSync(uiPath, uiConfigText(config));
    say(`${replaced ? "replaced" : "created"} ${UI_CONFIG}`);
  }

  const missing = missingPackages(root);
  if (missing.length > 0) say(`Tailwind needs: bun add -d ${missing.join(" ")}`);
  say("next: whippet ui add button card (whippet ui list shows every component)");
  return code;
}
