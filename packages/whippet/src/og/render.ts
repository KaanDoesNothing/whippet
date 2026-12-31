/**
 * Turns the SVG an Open Graph template renders into a 1200 × 630 PNG (decision 0466). `Bun.Image` decodes JPEG,
 * PNG, WebP and GIF but not SVG, so the rasterizer is resvg compiled to WebAssembly, `@resvg/resvg-wasm`: an
 * optional peer dependency with no native install, loaded only when a site generates images.
 */
import { join } from "node:path";
import { loadPackage, member } from "../styles/packages";

/** The size link previews expect. */
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/** The constructor of the WebAssembly renderer, as far as Whippet uses it. */
type Renderer = new (
  svg: string,
  options: {
    readonly fitTo: { readonly mode: "width"; readonly value: number };
    readonly font: { readonly fontBuffers: Uint8Array[]; readonly loadSystemFonts: false };
  },
) => { render(): { asPng(): Uint8Array }; free(): void };

let ready: Promise<Renderer> | null = null;

/** The WebAssembly file, found where `loadPackage` found the package: the project first, then Whippet. */
function wasmPath(root: string): string {
  try {
    return Bun.resolveSync("@resvg/resvg-wasm/index_bg.wasm", join(root, "package.json"));
  } catch {
    return Bun.resolveSync("@resvg/resvg-wasm/index_bg.wasm", import.meta.dir);
  }
}

/** The package's exports, reached through small checks so Whippet type-checks without it installed (0153). */
async function load(root: string): Promise<Renderer> {
  const module = await loadPackage("@resvg/resvg-wasm", root, "Open Graph images");
  const init = member(module, "initWasm");
  const Resvg = member(module, "Resvg");
  if (typeof init !== "function" || typeof Resvg !== "function") {
    throw new Error("whippet: og: @resvg/resvg-wasm has no initWasm or Resvg. Install version 2.");
  }
  const wasm = wasmPath(root);
  await Reflect.apply(init, undefined, [await Bun.file(wasm).arrayBuffer()]);
  // Checked above to be a function; its shape is resvg-wasm 2's documented constructor.
  return Resvg as Renderer;
}

/**
 * Renders `svg` to a PNG 1200 pixels wide with the given fonts; the WebAssembly module is loaded once per process.
 * Throws a `MissingPackageError` naming the install command when `@resvg/resvg-wasm` is missing.
 *
 * @example
 * ```ts
 * const png = await svgToPng('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">…</svg>', fonts, root);
 * ```
 */
export async function svgToPng(
  svg: string,
  fonts: readonly Uint8Array[],
  root: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (ready === null) {
    const loading = load(root);
    ready = loading;
    // A missing package is reported on every request until it is installed, not cached as a failure.
    loading.catch(() => {
      if (ready === loading) ready = null;
    });
  }
  const Resvg = await ready;
  const renderer = new Resvg(svg, {
    fitTo: { mode: "width", value: OG_WIDTH },
    font: { fontBuffers: [...fonts], loadSystemFonts: false },
  });
  try {
    return new Uint8Array(renderer.render().asPng());
  } finally {
    renderer.free();
  }
}
