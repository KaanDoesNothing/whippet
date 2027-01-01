// Registers the `.whip` loader before tests import any template. Listed in bunfig.toml.
import { plugin } from "bun";
import { whippetPlugin } from "whippet-lang/bun";

void plugin(whippetPlugin());
