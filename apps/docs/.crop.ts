// Temporary: crops the top of a screenshot run to a viewport-sized image (deleted after use).
import { chromium } from "playwright";
const [out, name, path, w, theme, h] = process.argv.slice(2) as [string, string, string, string, "light" | "dark", string?];
const browser = await chromium.launch();
const page = await (await browser.newContext({ colorScheme: theme })).newPage();
await page.setViewportSize({ width: Number(w), height: Number(h ?? 900) });
await page.goto("http://localhost:4321" + path);
if (process.argv[8]) await page.evaluate(process.argv[8]);
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/${name}.png` });
await browser.close();
