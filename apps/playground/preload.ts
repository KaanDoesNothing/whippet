// Registers the `.whip` loader before a test builds the app. Listed in bunfig.toml.
import { plugin } from "bun";
import { whippetPlugin } from "whippet-lang/bun";

void plugin(whippetPlugin());
