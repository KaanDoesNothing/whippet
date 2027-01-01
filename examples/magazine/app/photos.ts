/**
 * The articles' photos by name. Frontmatter names a photo (`image: kiln`) and the templates look it up here,
 * because a template can only import a file whose path it knows when it compiles. Every photo is a placeholder
 * drawn by scripts/placeholders.ts.
 */
import type { ImageAsset } from "whippet-lang/image";
import bridges from "./assets/photos/bridges.jpg";
import glacier from "./assets/photos/glacier.jpg";
import kiln from "./assets/photos/kiln.jpg";
import lighthouse from "./assets/photos/lighthouse.jpg";
import loom from "./assets/photos/loom.jpg";
import market from "./assets/photos/market.jpg";
import nightFerry from "./assets/photos/night-ferry.jpg";
import orchard from "./assets/photos/orchard.jpg";
import saltMarsh from "./assets/photos/salt-marsh.jpg";
import terraces from "./assets/photos/terraces.jpg";

const photos: Readonly<Record<string, ImageAsset>> = {
  bridges,
  glacier,
  kiln,
  lighthouse,
  loom,
  market,
  "night-ferry": nightFerry,
  orchard,
  "salt-marsh": saltMarsh,
  terraces,
};

/**
 * The photo named `name`. Throws for an unknown name, so a typo in frontmatter fails the page (and the build)
 * instead of rendering a broken image.
 *
 * @example
 * ```ts
 * photo("kiln").width; // 1600
 * ```
 */
export function photo(name: string): ImageAsset {
  const found = photos[name];
  if (found === undefined) throw new Error(`No photo named "${name}" in app/photos.ts.`);
  return found;
}

/** Every photo name, for tests. */
export const photoNames: readonly string[] = Object.keys(photos);
