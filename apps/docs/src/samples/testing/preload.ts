// preload.ts: lets Bun import .whip files in tests and scripts. `whippet dev` registers the loader itself.
import { plugin } from "bun";
import { whippetPlugin } from "whippet-lang/bun";

void plugin(whippetPlugin());
