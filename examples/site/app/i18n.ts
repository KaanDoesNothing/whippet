/**
 * Registers the English catalog as the shape of every catalog (decision 0297), so `t("nav.abuot")` in a template is
 * a type error in `whippet check` and the editor. Nothing runs here: it is a type declaration.
 */
import type en from "./locales/en.json";

declare module "whippet-lang/i18n" {
  interface Register {
    messages: typeof en;
  }
}
