// GET /api/preview/:id: the sandboxed frame's page for a compiled template (decision 0337).
import type { ApiContext } from "whippet-lang/app";
import { previewPage } from "../../preview";

export function GET({ params, url }: ApiContext<{ id: string }>) {
  return previewPage(params.id, url.origin);
}
