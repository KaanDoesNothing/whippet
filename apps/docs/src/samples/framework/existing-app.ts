// server.ts of an existing Elysia app
import { Elysia } from "elysia";
import { whippet } from "whippet-lang/elysia";
import { signOut } from "./sign-out";

const app = signOut(
  new Elysia().use(
    whippet({
      secret: Bun.env.WHIPPET_SECRET ?? "",
      session: {},
      root: import.meta.dir, // pages and public are relative to this file, wherever the app is started
      pages: "app/pages",
      public: "public",
    }),
  ),
)
  // The app's own routes stay as they are.
  .get("/api/health", () => ({ ok: true }))
  .listen(Number(Bun.env.PORT ?? 3000));

console.log(`Listening on ${app.server?.url.href ?? "?"}`);
