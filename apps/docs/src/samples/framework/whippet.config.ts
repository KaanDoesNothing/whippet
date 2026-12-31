import { defineConfig } from "whippet-lang/config";
import { sqliteSessionStore } from "whippet-lang/session";
import { db } from "./app/db";

export default defineConfig({
  // Keys: the first signs and encrypts, every one verifies and decrypts. To rotate, put the new key first.
  secret: [Bun.env.WHIPPET_SECRET ?? "", Bun.env.WHIPPET_OLD_SECRET ?? ""].filter(Boolean),
  session: {
    store: sqliteSessionStore(db), // default "cookie": an encrypted cookie
    maxAge: "8h", // seconds, or "<n>s", "m", "h", "d", "w"
    rolling: false, // true renews the expiry on activity, at most once a minute
    cookieName: "whippet_session", // "__Host-" is added in production
  },
  auth: { loginPath: "/login" }, // where requireSession sends signed-out visitors
  crossSite: {
    allowOrigins: ["https://admin.example.com"], // other origins whose pages may post here
    skip: (request) => new URL(request.url).pathname.startsWith("/webhooks/"),
  },
  pages: "app/pages", // file routes; the folder must be named pages
  public: "public", // static files, served as they are
  root: ".", // what pages and public are relative to
  production: Bun.env.NODE_ENV === "production", // hides error details; whippet dev and start set it
  onError: (error, id) => console.error(`error ${id}`, error), // server errors in production
});
