import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
const root = process.cwd();
const app = await createApp(await loadConfig(root), { root, dev: true });
const ask = async (p: string, headers: Record<string, string> = {}) => {
  const r = await app.handle(new Request("http://localhost" + p, { headers }));
  console.log("==", p, r.status, JSON.stringify(Object.fromEntries(r.headers)), "\n", (await r.text()).slice(0, 2500));
};
await ask("/de/about");
await ask("/de/no/such");
await ask("/sitemap.xml");
await ask("/", { "accept-language": "de-DE,de;q=0.9" });
await ask("/", { "accept-language": "de", "user-agent": "Googlebot/2.1" });
await ask("/de/about", { referer: "http://localhost/about" });
await ask("/de/oops");
