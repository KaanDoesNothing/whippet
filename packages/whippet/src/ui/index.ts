/**
 * `whippet-lang/ui` (decisions 0016 and 0520 to 0529): accessible components written in Whippet. Each one is a
 * `.whip` file imported by path, so a page sends only the browser code and styles of the components it uses:
 *
 * ```pug
 * @import Tabs from "whippet-lang/ui/Tabs.whip"
 * ```
 *
 * This entry point is the module that makes them auto-imports instead (decision 0436).
 */
import { join } from "node:path";
import { defineModule, type WhippetModule } from "../modules/define";

// Class helpers for components styled with Tailwind, as the shadcn/ui port is (decision 0654). Server code: templates
// call them in class values computed from props.
export { cn, type ClassValue } from "./cn";
export { variants, type VariantConfig, type VariantProps, type VariantSelection } from "./variants";

/**
 * An element name, for an `as` prop that a component renders with `{as}(...)` (decision 0673).
 *
 * @example
 * ```ts
 * const tag: ElementTag = "label";
 * ```
 */
export type ElementTag = keyof HTMLElementTagNameMap;

/** The folder of the public components; their internal parts live next to it and are not auto-imported. */
const COMPONENTS = join(import.meta.dir, "components");

/**
 * Makes every `whippet-lang/ui` component an auto-import (decision 0436), so templates call `Tabs(...)` without an
 * `@import` line. Needs `autoImports` on, which is off by default (decision 0445).
 *
 * @example
 * ```ts
 * import { defineConfig } from "whippet-lang/config";
 * import { ui } from "whippet-lang/ui";
 *
 * export default defineConfig({ autoImports: true, modules: [ui] });
 * ```
 */
export const ui: WhippetModule<object> = defineModule({
  meta: { name: "whippet-lang/ui" },
  setup(_options, whippet) {
    whippet.addComponentsDir(COMPONENTS);
  },
});
