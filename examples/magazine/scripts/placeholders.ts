/**
 * Draws the magazine's placeholder photos: abstract landscapes made of a few shapes, from a seeded random
 * generator, rendered from SVG with resvg and saved as JPEG with `Bun.Image`. Nothing here is a photo of a real
 * place or person, so the images need no licence. The files are committed; run this again only to change them:
 *
 *   bun examples/magazine/scripts/placeholders.ts
 */
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { join } from "node:path";

const OUT = join(import.meta.dir, "..", "app", "assets", "photos");

/** One image per article, named like the article's `image` frontmatter. */
const IMAGES: readonly { readonly name: string; readonly hue: number; readonly seed: number }[] = [
  { name: "salt-marsh", hue: 190, seed: 1 },
  { name: "night-ferry", hue: 230, seed: 2 },
  { name: "orchard", hue: 95, seed: 3 },
  { name: "kiln", hue: 18, seed: 4 },
  { name: "terraces", hue: 140, seed: 5 },
  { name: "lighthouse", hue: 205, seed: 6 },
  { name: "market", hue: 35, seed: 7 },
  { name: "glacier", hue: 180, seed: 8 },
  { name: "loom", hue: 320, seed: 9 },
  { name: "bridges", hue: 260, seed: 10 },
];

/** A small deterministic generator (mulberry32), so the same seed always draws the same picture. */
function random(seed: number): () => number {
  let state = seed * 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function landscape(hue: number, seed: number): string {
  const next = random(seed);
  const width = 1600;
  const height = 900;
  const layers: string[] = [];
  for (let layer = 0; layer < 5; layer++) {
    const base = 380 + layer * 110;
    const points: string[] = [`0,${String(height)}`];
    for (let x = 0; x <= width; x += 80) points.push(`${String(x)},${String(Math.round(base - next() * 120))}`);
    points.push(`${String(width)},${String(height)}`);
    const light = 70 - layer * 12;
    layers.push(`<polygon points="${points.join(" ")}" fill="hsl(${String(hue + layer * 8)} 35% ${String(light)}%)"/>`);
  }
  const sunX = Math.round(200 + next() * 1200);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="hsl(${String(hue)} 60% 85%)"/><stop offset="1" stop-color="hsl(${String(hue + 30)} 50% 95%)"/>
  </linearGradient></defs>
  <rect width="${String(width)}" height="${String(height)}" fill="url(#sky)"/>
  <circle cx="${String(sunX)}" cy="220" r="90" fill="hsl(${String(hue + 180)} 80% 88%)"/>
  ${layers.join("\n  ")}
</svg>`;
}

await initWasm(await Bun.file(Bun.resolveSync("@resvg/resvg-wasm/index_bg.wasm", import.meta.dir)).arrayBuffer());
for (const image of IMAGES) {
  const png = new Resvg(landscape(image.hue, image.seed)).render().asPng();
  const jpeg = await new Bun.Image(png).jpeg({ quality: 78, progressive: true }).bytes();
  await Bun.write(join(OUT, `${image.name}.jpg`), jpeg);
  console.log(`wrote ${image.name}.jpg (${String(Math.round(jpeg.byteLength / 1024))} kB)`);
}
