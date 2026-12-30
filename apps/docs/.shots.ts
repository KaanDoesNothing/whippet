// Temporary screenshot helper (scratch; deleted after use). Lives here so it resolves playwright from the workspace.
import { chromium } from "playwright";
const out = process.argv[2]!;
const prefix = process.argv[3]!;
const paths = (process.argv[4] ?? "/,/guides/routing,/errors,/tooling/eslint").split(",");
const widths = (process.argv[5] ?? "1440,820,360").split(",").map(Number);
const full = process.argv[6] !== "viewport";
const browser = await chromium.launch();
for (const theme of ["light", "dark"] as const) {
  const ctx = await browser.newContext({ colorScheme: theme });
  const page = await ctx.newPage();
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const p of paths) {
      await page.goto("http://localhost:4321" + p);
      const name = `${prefix}-${p === "/" ? "home" : p.slice(1).replaceAll("/", "_")}-${w}-${theme}.png`;
      await page.screenshot({ path: `${out}/${name}`, fullPage: full });
    }
  }
  await ctx.close();
}
await browser.close();
