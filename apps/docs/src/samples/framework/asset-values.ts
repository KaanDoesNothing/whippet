// Asset imports work in TypeScript too, for server routes or helpers that need an image's URL or size.
import { image } from "whippet-lang/image";
import type { ImageAsset } from "whippet-lang/image";
import font from "./assets/inter.woff2";
import photo from "./assets/team.jpg";

photo.src; // "/_whippet/assets/team.3f9a0c1d2e4b5a6c.jpg"
photo.width; // 2400, read from the file when it is imported
photo.variants.map((copy) => copy.width); // [320, 640, 960, 1280, 1920]
font.type; // "font/woff2"

// The attributes of a responsive <img>, here drawn at most 600 pixels wide.
export const teamPhoto = image(photo, { alt: "The team at the 2026 meetup", width: 600 });

// A preload link for the font, for a layout's head.
export const fontPreload = { rel: "preload", href: font.src, as: "font", type: font.type, crossorigin: "" };

export function largest(asset: ImageAsset): string {
  return asset.variants.at(-1)?.src ?? asset.src;
}
