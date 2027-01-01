/**
 * Registers the English catalog as the shape of every catalog, so `t("nav.hom")` is a type error in
 * `whippet check`. The empty type import keeps a plain `tsc` happy too (decision 0870, papercut 9).
 */
import type {} from "whippet-lang/i18n";
import type en from "./locales/en.json";

declare module "whippet-lang/i18n" {
  interface Register {
    messages: typeof en;
  }
}
