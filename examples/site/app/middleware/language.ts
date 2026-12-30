/** Runs before every page and server route of the site (decision 0212): every answer names its language. */
import { defineMiddleware } from "whippet-lang/app";
import { locale } from "whippet-lang/i18n";

export default defineMiddleware(({ headers }) => {
  headers.set("content-language", locale());
});
