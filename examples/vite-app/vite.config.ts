// Whippet inside a Vite app (decision 0475): the plugin compiles `.whip` and `.md` files for the server render and
// serves their client code to the browser.
import { defineConfig } from "vite";
import { whippetPlugin } from "whippet-lang/vite";

export default defineConfig({
  plugins: [whippetPlugin()],
});
