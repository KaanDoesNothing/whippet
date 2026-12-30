import { defineConfig } from "whippet-lang/config";
import { MAX_SOURCE } from "./app/limits";
import "./app/context";
import { createLimiter } from "./app/rate-limit";

// The playground compiles what visitors type, so it limits how much and how often (decision 0337). It runs on your
// own machine with `bun run playground`; it is not deployed anywhere.
const take = createLimiter({ capacity: 40, perSecond: 2 });

export default defineConfig({
  // Nothing here is secret: snapshots hold only the template. A fresh key per process keeps one out of the repository.
  secret: Bun.env.WHIPPET_SECRET ?? crypto.randomUUID() + crypto.randomUUID(),
  context: ({ request, server }) => ({ ip: server?.requestIP(request)?.address ?? "unknown" }),
  // Every visitor may use every snapshot: a template is all it holds.
  identity: () => "playground",
  live: {
    // The template, JSON-escaped, plus the snapshot: a template of MAX_SOURCE characters fits with room to spare.
    maxBody: MAX_SOURCE * 8,
    rateLimit: ({ ctx }) => take(ctx.ip),
  },
  securityHeaders: {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        // `whippet dev` inlines component styles; a build links them.
        "style-src": ["'self'", "'unsafe-inline'"],
        "frame-src": ["'self'"],
        "object-src": ["'none'"],
        "base-uri": ["'none'"],
      },
    },
  },
});
