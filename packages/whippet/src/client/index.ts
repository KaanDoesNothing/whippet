/**
 * The browser runtime's entry point (decisions 0190 and 0271). The plugin serves this file bundled and minified,
 * and `@whippetHead` links it on pages with a live or client component.
 *
 * The action endpoint is the plugin's `path`, which is where this script is served from:
 * `<path>/runtime/<hash>.js`, so the page needs no configuration. A page's client modules come in a second
 * script that imports {@link register} from this one by URL, so both share this one instance.
 */
import { chunks } from "./chunks";
import { connectAll, isClientBinding, register, setLiveLookup } from "./client";
import { connect, type LiveConnection } from "./component";
import { watchDialogs } from "./dialog";
import { NAVIGATED } from "./navigate/events";
import { trackInput } from "./preserve";

/** The plugin's `path`, from this script's own URL. */
function endpoint(): string {
  const url = new URL(import.meta.url);
  return url.pathname.replace(/\/runtime\/[^/]+$/, "");
}

const path = endpoint();
const links = new Map<Element, LiveConnection>();
setLiveLookup((root) => {
  const live = root.closest("[data-whippet]");
  return live === null ? null : (links.get(live) ?? null);
});
trackInput(document);
/** Connects every live component on the page that is not connected yet. */
const connectLive = () => {
  for (const root of document.querySelectorAll("[data-whippet]")) {
    if (!links.has(root)) links.set(root, connect(root, path, { isClientBinding, morphed: connectAll }));
  }
};
connectLive();
// Content a streamed page placed late may hold live and client components too (decisions 0741 and 0776); a client
// component whose module the page had already registered starts here.
document.addEventListener("whippet:streamed", () => {
  connectLive();
  connectAll(document.documentElement);
});
watchDialogs(document);
// What a live component needs once its first answer comes back, or does not: fetched once the page has loaded,
// off the critical path (decision 0612). The notice says when the server cannot be reached, when a chunk could
// not load either. A failure here is tried again when the chunk is needed.
const prefetch = () => {
  setTimeout(() => {
    // Only live components send actions; a page with client components alone needs neither.
    if (links.size === 0) return;
    chunks.view().catch(() => undefined);
    chunks.notice().catch(() => undefined);
  });
};
if (document.readyState === "complete") prefetch();
else addEventListener("load", prefetch);
// After a page swap (decision 0312) the new page's components start; persisted ones are connected already.
document.addEventListener(NAVIGATED, () => {
  // Components the swap removed stop: their effects and `.window` listeners would keep running. Persisted
  // ones (`data-persist`) are still in the document and keep going.
  for (const [root, link] of links) {
    if (!root.isConnected) {
      link.release();
      links.delete(root);
    }
  }
  connectLive();
  connectAll(document.documentElement);
});

export { register };
// The URL checks, which the core holds anyway: page bundles import them from here instead of carrying a second
// copy (decision 0682).
export * from "../server/url";
