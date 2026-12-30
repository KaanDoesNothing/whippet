/**
 * Registers the `.whip` loader with Bun's runtime. List it as a preload in `bunfig.toml`:
 *
 * @example
 * ```toml
 * preload = ["./node_modules/whippet-lang/src/register.ts"]
 * ```
 */
import { plugin } from "bun";
import { whippetPlugin } from "./bun";

void plugin(whippetPlugin());
