import { defineConfig } from "whippet-lang/config";

// Server push and a WebSocket route (decisions 0420 to 0428): a chat room that every open page sees change,
// under a strict Content Security Policy with smooth navigation.
export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  public: "./public",
  navigation: true,
  securityHeaders: {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        "style-src": ["'self'"],
        "connect-src": ["'self'"],
        "object-src": ["'none'"],
        "base-uri": ["'self'"],
      },
    },
  },
});
