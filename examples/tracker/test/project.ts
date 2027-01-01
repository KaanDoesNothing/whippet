/**
 * Loads the tracker's config before a test imports app modules, as `whippet dev` does. The config imports
 * app/db.ts, so the database finds the project's migrations even when `bun test` runs from the repository's root
 * (decision 0876). Import it first, after ./setup.
 */
import { join } from "node:path";
import { loadConfig } from "whippet-lang/config";

export const root = join(import.meta.dir, "..");
export const config = await loadConfig(root);
