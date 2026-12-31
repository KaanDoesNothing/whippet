import { join } from "node:path";
import { defineModule } from "whippet-lang/modules";

/**
 * A tiny analytics module: a script on every page that reports the path, and the API route that counts the
 * reports. Paths are absolute, from this file's folder, because a module may live anywhere.
 */
export default defineModule({
  meta: { name: "analytics" },
  setup(_options, whippet) {
    // A file, not inline code, so a strict Content-Security-Policy (`script-src 'self'`) allows it.
    whippet.addHead({ script: [{ src: "/analytics.js", defer: true }] });
    whippet.addPublicDir(join(import.meta.dir, "public"));
    whippet.addApiRoute({ path: "/api/views", file: join(import.meta.dir, "views.ts") });
  },
});
