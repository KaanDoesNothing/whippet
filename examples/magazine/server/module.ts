/**
 * Everything of the magazine that needs a server: the two form posts and the routes of the feeds and the search
 * index. It is a module rather than `app/api` and `app/server.ts` because `whippet build --static` refuses a
 * project with those files, even when the rest of the site is static (finding 1 of decision 0910); the config
 * leaves the module out of the static edition.
 */
import { join } from "node:path";
import { defineModule } from "whippet-lang/modules";
import { feedRoutes } from "./feeds";

export default defineModule({
  meta: { name: "magazine-server" },
  setup(_options, whippet) {
    whippet.addApiRoute({ path: "/api/contact", file: join(import.meta.dir, "api", "contact.ts") });
    whippet.addApiRoute({ path: "/api/newsletter", file: join(import.meta.dir, "api", "newsletter.ts") });
    whippet.addPlugin(feedRoutes());
  },
});
