/**
 * The browser runtime's entry point (decision 0190). The plugin serves this file bundled and minified, and
 * `@whippetHead` links it only on pages with a live component.
 *
 * The action endpoint is the plugin's `path`, which is where this script is served from:
 * `<path>/runtime/<hash>.js`, so the page needs no configuration.
 */
import { connect } from "./component";
import { trackInput } from "./preserve";

/** The plugin's `path`, from this script's own URL. */
function endpoint(): string {
  const url = new URL(import.meta.url);
  return url.pathname.replace(/\/runtime\/[^/]+$/, "");
}

const path = endpoint();
trackInput(document);
for (const root of document.querySelectorAll("[data-whippet]")) connect(root, path);
