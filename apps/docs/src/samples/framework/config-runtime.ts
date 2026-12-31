// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  runtimeConfig: {
    // Server only. Set WHIPPET_PAYMENTS_KEY in production.
    paymentsKey: "",
    // A number: WHIPPET_RETRIES=5 must be a number, or the server does not start.
    retries: 3,
    // Sent to the browser too. Set WHIPPET_PUBLIC_API_BASE to override.
    public: { apiBase: "/api" },
  },
});
