// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  telemetry: {
    serviceName: "shop",
    // Spans made with @opentelemetry/api (libraries, instrumentations, your code) join Whippet's traces.
    otelApi: true,
  },
});
