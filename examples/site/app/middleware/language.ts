/** Runs before every page and server route of the site (decision 0212): every answer is in English. */
import { defineMiddleware } from "whippet-lang/app";

export default defineMiddleware(({ headers }) => {
  headers.set("content-language", "en");
});
