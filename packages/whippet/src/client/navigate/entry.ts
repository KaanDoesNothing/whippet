/**
 * The navigation script's entry point (decision 0311): a file of its own, linked from `@whippetHead` on every page
 * when `navigation` is on, so pages without live components stay free of the live runtime. It reads its settings
 * from the page's meta tag and does nothing without them.
 */
import { startNavigation } from "./navigate";
import { parseSettings, SETTINGS_META } from "./settings";

const settings = parseSettings(document.querySelector(`meta[name="${SETTINGS_META}"]`)?.getAttribute("content"));
if (settings !== null) startNavigation(settings);
