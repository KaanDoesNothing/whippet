// GET /api/preview/module/:id: the generated module the frame imports.
import type { ApiContext } from "whippet-lang/app";
import { previewModule, script } from "../../../preview";

export function GET({ params, notFound }: ApiContext<{ id: string }>) {
  return script(previewModule(params.id) ?? notFound());
}
