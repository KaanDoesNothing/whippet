/**
 * The English catalog is the shape of every catalog, so `t("issues.titel")` is a type error in `whippet check`.
 * Nothing runs here: it is a type declaration.
 */
import type en from "./locales/en.json";
// Brings the module into a project whose .ts files do not import it otherwise, so the augmentation finds it.
import type {} from "whippet-lang/i18n";

declare module "whippet-lang/i18n" {
  interface Register {
    messages: typeof en;
  }
}
