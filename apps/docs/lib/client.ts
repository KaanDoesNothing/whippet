/**
 * Bundles the site's own browser script (`client/site.ts` for search, copy buttons and the theme toggle) into
 * `public/`, where `whippet dev` serves them and `whippet build` copies them. They are this
 * site's scripts, not Whippet's runtime; the framework has no step for a project's own scripts yet (decision 0283).
 *
 * Run by `bun run build` and `bun run dev` in `apps/docs` before Whippet starts.
 */
import { join } from "node:path";
import { DOCS_ROOT } from "./paths";

const result = await Bun.build({
  entrypoints: [join(DOCS_ROOT, "client/site.ts")],
  outdir: join(DOCS_ROOT, "public"),
  target: "browser",
  minify: true,
});
if (!result.success) throw new AggregateError(result.logs, "Building the site scripts failed");
