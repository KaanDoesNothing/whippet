import type { ApiContext } from "whippet-lang/app";

// Page views by path, in memory: enough for an example, gone on restart.
const views = new Map<string, number>();

/** `navigator.sendBeacon` posts the path as plain text. */
export function POST({ body }: ApiContext) {
  const path = typeof body === "string" && body.startsWith("/") ? body.slice(0, 200) : "/";
  views.set(path, (views.get(path) ?? 0) + 1);
  return { ok: true };
}

export function GET() {
  return Object.fromEntries(views);
}
