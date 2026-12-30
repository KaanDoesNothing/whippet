// GET /api/preview/runtime: the runtime that generated modules import, for the frame.
import { previewRuntime, script } from "../../preview";

export async function GET() {
  return script(await previewRuntime());
}
