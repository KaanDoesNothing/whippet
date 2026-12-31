// Registers the `.whip` loader before server.ts imports any view. Listed in bunfig.toml.
import { plugin } from "bun";
import { whippetPlugin } from "whippet-lang/bun";

void plugin(whippetPlugin());
