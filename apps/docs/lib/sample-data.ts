/**
 * The checked samples, for the `Sample`, `Output`, `Snippet` and `Message` components. The checking machinery
 * (Shiki, the compiler, `whippet check`) is imported from the sources at runtime rather than bundled into
 * `dist/server.js`: the pages only need it while `whippet build --prerender` renders them.
 */
import { importFromDocs } from "./paths";

const { docsSamples } = await importFromDocs<typeof import("./samples")>("lib/samples.ts");

/**
 * Every sample, checked once per process; a sample that disagrees with the compiler throws here.
 *
 * @example
 * samples.sample("start/Hello"); // highlighted HTML
 */
export const samples = await docsSamples();
