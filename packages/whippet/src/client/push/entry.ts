/**
 * The push script's entry point (decision 0424): a file of its own, linked from `@whippetHead` only on pages with
 * a listening live component, so other pages and the runtime stay as small as before. The endpoint is the
 * plugin's `path`, where this script is served from: `<path>/push/<hash>.js`.
 */
import { startPush } from "./push";

startPush(new URL(import.meta.url).pathname.replace(/\/push\/[^/]+$/, ""));
