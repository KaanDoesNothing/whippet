/**
 * Smooth page navigation (decision 0011): same-origin link clicks and GET form submissions fetch the next page and
 * swap it in place, with history, scroll, focus, prefetch and a progress bar. Anything unexpected falls back to a
 * full load, so the worst case is the behaviour without JavaScript.
 */
import { pageCache } from "./cache";
import { formTarget, linkTarget, samePage } from "./eligible";
import { NAVIGATE, NAVIGATED, type NavigationDetail } from "./events";
import { fetchPage, type Fetched } from "./fetch";
import type { Position, Rest } from "./late";
import { announce, focusTarget, moveFocus } from "./focus";
import { clickFacts, formFacts, linkFacts, linkOf } from "./links";
import { startPrefetch } from "./prefetch";
import { startProgress } from "./busy";
import { parseSettings, SETTINGS_META, type NavigationSettings } from "./settings";
import { chunks } from "./chunks";
import { prepareHead, runnable, snapshotPage, swapBody } from "./swap";

/** How long a prefetched page may wait for its click. */
const PREFETCH_MAX_AGE_MS = 30_000;
/** How long a prefetched streamed page keeps its response open after its shell arrived (decision 0802). */
const PREFETCH_HOLD_MS = 3000;
/** How long a page kept for back and forward is shown without asking the server again. */
const RESTORE_MAX_AGE_MS = 5 * 60_000;
/** How long scrolling must pause before the position is written to `history.state` (browsers limit writes). */
const SCROLL_SAVE_MS = 150;

/** What navigation keeps in `history.state`, next to whatever the app keeps there. */
interface EntryState extends Position {
  readonly id: string;
}

const STATE_KEY = "whippet";
/** The id of an SPA fallback's shell table; `ID` in `./spa.ts`, repeated so pages without it never load that chunk. */
const SPA_TABLE = "whippet-spa";
/** Elements that pair across a view transition (decision 0355). */
const NAMED = "[data-transition-name]";
/** The fields whose typed values the copy for back and forward keeps; `FIELDS` in `./fields.ts`. */
const FIELDS = "input, textarea, select";

function entryOf(state: unknown): EntryState | null {
  if (typeof state !== "object" || state === null) return null;
  const entry: unknown = Reflect.get(state, STATE_KEY);
  if (typeof entry !== "object" || entry === null) return null;
  const id: unknown = Reflect.get(entry, "id");
  const x: unknown = Reflect.get(entry, "x");
  const y: unknown = Reflect.get(entry, "y");
  if (typeof id !== "string" || typeof x !== "number" || typeof y !== "number") return null;
  return { id, x, y };
}

/** `history.state` with navigation's entry set, keeping fields the app stored with its own `pushState`. */
function withEntry(state: unknown, entry: EntryState): object {
  return { ...(typeof state === "object" && state !== null ? state : {}), [STATE_KEY]: entry };
}

const newEntry = (): EntryState => ({ id: crypto.randomUUID(), x: 0, y: 0 });
const withoutHash = (url: URL): string => url.href.replace(/#.*$/, "");

/** The settings of the page in `root`, from its meta tag. */
function settingsOf(root: Document): NavigationSettings | null {
  return parseSettings(root.querySelector(`meta[name="${SETTINGS_META}"]`)?.getAttribute("content"));
}

/**
 * Starts navigation on this page with `settings`. Called once by the navigation script.
 *
 * @example
 * ```ts
 * const settings = parseSettings(meta.content);
 * if (settings !== null) startNavigation(settings);
 * ```
 */
export function startNavigation(settings: NavigationSettings): void {
  const prefetched = pageCache<Promise<Fetched>>(settings.cache, PREFETCH_MAX_AGE_MS, () => Date.now());
  const restorable = pageCache<Document>(settings.cache, RESTORE_MAX_AGE_MS, () => Date.now());
  /** Scroll positions by entry id, kept in memory on every scroll; `history.state` gets them when scrolling pauses. */
  const positions = new Map<string, Position>();
  let entry: EntryState = entryOf(history.state) ?? { ...newEntry(), x: scrollX, y: scrollY };
  /** The URL of the page on screen, which differs from `location` for a moment during back and forward. */
  let shown = new URL(location.href);
  let controller: AbortController | null = null;
  /** The copy {@link keep} is still completing; a swap waits for it, so it holds the page that was left. */
  let kept: Promise<void> | undefined;
  /** The prefetch the latest click took, which a streamed page's hold must not let go (decision 0802). */
  let claimed: Promise<Fetched> | undefined;
  /**
   * Keeps the page on screen for the way back, unless it is a streamed page whose late content is still arriving
   * (`STREAMING` in `./late.ts`): its copy would keep the pending content for good.
   */
  const keep = () => {
    if (document.body.hasAttribute("data-w-streaming")) return;
    const copy = snapshotPage();
    restorable.set(entry.id, copy);
    // Typed values are copied by a chunk, on pages with fields only (decision 0804); the swap waits for it.
    if (document.querySelector(FIELDS) !== null) {
      kept = chunks.fields().then(
        (module) => {
          module.copyFields(document, copy);
        },
        // Offline: the copy shows the fields as the server sent them, as a full load would.
        () => undefined,
      );
    }
  };

  history.scrollRestoration = "manual";
  history.replaceState(withEntry(history.state, entry), "");
  // With manual restoration the browser no longer restores scroll after a reload or a return; navigation does it.
  const [timing] = performance.getEntriesByType("navigation");
  if (timing instanceof PerformanceNavigationTiming && timing.type !== "navigate" && (entry.x !== 0 || entry.y !== 0)) {
    scrollTo(entry.x, entry.y);
  }

  let scrollTimer: ReturnType<typeof setTimeout> | undefined;
  const writeScroll = () => {
    clearTimeout(scrollTimer);
    entry = { ...entry, ...(positions.get(entry.id) ?? { x: scrollX, y: scrollY }) };
    history.replaceState(withEntry(history.state, entry), "");
  };
  window.addEventListener(
    "scroll",
    () => {
      positions.set(entry.id, { x: scrollX, y: scrollY });
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(writeScroll, SCROLL_SAVE_MS);
    },
    { passive: true },
  );
  // A hash link on the same page adds an entry the browser made, without navigation's state.
  window.addEventListener("hashchange", () => {
    if (entryOf(history.state) !== null) return;
    entry = { ...newEntry(), x: scrollX, y: scrollY };
    history.replaceState(withEntry(history.state, entry), "");
  });

  const fullLoad = (url: string, replace: boolean) => {
    if (replace) location.replace(url);
    else location.assign(url);
  };

  /** Turns fetched HTML into a page, or `null` when it must load fully (no settings, another build). */
  const parse = (html: string): Document | null => {
    const next = new DOMParser().parseFromString(html, "text/html");
    return settingsOf(next)?.build === settings.build ? next : null;
  };

  /**
   * The page to show for `url`: `next` itself, or, when `next` is an SPA build's fallback with a shell for `url`,
   * that shell with the URL's parameters filled in (decision 0508). `null` when the shell cannot be shown.
   */
  const asShell = async (next: Document, url: URL, signal: AbortSignal): Promise<Document | null> => {
    // Only a fallback carries the table, so other pages never load the shell code (decision 0647).
    if (next.getElementById(SPA_TABLE) === null) return next;
    const { fillParams, matchShell, spaRoutes } = await chunks.spa();
    const found = matchShell(spaRoutes(next), url.pathname);
    if (found === null) return next;
    const outcome = await fetchPage(new URL(found.shell, url).href, signal);
    const shell = outcome.kind === "page" ? parse(outcome.html) : null;
    if (shell !== null) fillParams(shell, found.params);
    return shell;
  };

  /**
   * Swaps `next` in, then places scroll and focus. Changes nothing when a newer navigation started while the new
   * stylesheets loaded. For a streamed page, `rest` is its late content: the navigation's progress ends (`done`)
   * and the content is placed as it arrives (decision 0775), until a newer navigation starts.
   */
  const show = async (
    next: Document,
    url: URL,
    scroll: Position | null,
    owner: AbortController,
    rest?: Rest | null,
    done?: () => void,
  ) => {
    const head = prepareHead(next);
    const animate =
      typeof document.startViewTransition === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Pairing named elements is a chunk (decision 0647); without names, or if it cannot load, the browser's own
    // cross-fade runs, which needs no code. The copy of the page left must be complete first (decision 0804).
    const [, named] = await Promise.all([
      head.before(),
      animate && (document.querySelector(NAMED) ?? next.querySelector(NAMED)) !== null
        ? chunks.transition().catch(() => null)
        : null,
      kept,
    ]);
    if (controller !== owner) return;
    // Scroll and focus belong to the new page's picture, so they are placed inside the transition (decision 0355).
    const update = () => {
      swapBody(next);
      head.after();
      shown = url;
      const target = focusTarget(document, url.hash);
      if (scroll !== null) scrollTo(scroll.x, scroll.y);
      else if (url.hash.length > 1 && target !== document.body) target.scrollIntoView();
      else scrollTo(0, 0);
      moveFocus(target);
    };
    if (named) await named.withViewTransition(update);
    else if (animate) await document.startViewTransition(update).updateCallbackDone;
    else update();
    announce(document.title);
    prefetch.refresh();
    document.dispatchEvent(new CustomEvent<NavigationDetail>(NAVIGATED, { detail: { url: url.href } }));
    if (rest) {
      done?.();
      // A `#hash` target or a saved position the shell is too short for is reached as the content arrives (0800).
      await rest.place(() => controller === owner, owner.signal, runnable, {
        hash: url.hash,
        scroll,
        focus: moveFocus,
      });
      // Links in the late content are prefetched too.
      prefetch.refresh();
    }
  };

  /** Starts a navigation, aborting the one in flight. */
  const begin = (): AbortController => {
    controller?.abort();
    controller = new AbortController();
    return controller;
  };
  const failed = (error: unknown, owner: AbortController, recover: () => void) => {
    if (controller !== owner) return;
    // A bug here must never strand the visitor on the old page: the browser loads the new one.
    console.error("[whippet] navigation failed, loading the page fully:", error);
    recover();
  };

  const go = async (url: URL, mode: "push" | "replace") => {
    const event = new CustomEvent<NavigationDetail>(NAVIGATE, { detail: { url: url.href }, cancelable: true });
    if (!document.dispatchEvent(event)) return;
    const owner = begin();
    const done = startProgress(settings.progress);
    try {
      const key = withoutHash(url);
      const outcome = await ((claimed = prefetched.take(key)) ?? fetchPage(key, owner.signal));
      if (controller !== owner) return;
      if (outcome.kind === "reload") {
        fullLoad(outcome.url, mode === "replace");
        return;
      }
      const finalUrl = new URL(outcome.url);
      // The response URL never has a hash; the visitor's still applies when no redirect changed the page.
      if (samePage(finalUrl, url)) finalUrl.hash = url.hash;
      const parsed = parse(outcome.html);
      // A static host's SPA fallback names the shell to show for this URL (decision 0508).
      const next = parsed === null ? null : await asShell(parsed, finalUrl, owner.signal);
      if (controller !== owner) return;
      if (next === null) {
        fullLoad(finalUrl.href, mode === "replace");
        return;
      }
      // Leaving: keep this page and its scroll position for the way back.
      writeScroll();
      keep();
      entry = newEntry();
      if (mode === "push") history.pushState(withEntry(null, entry), "", finalUrl.href);
      else history.replaceState(withEntry(history.state, entry), "", finalUrl.href);
      await show(next, finalUrl, null, owner, outcome.rest, done);
    } catch (error) {
      failed(error, owner, () => {
        fullLoad(url.href, mode === "replace");
      });
    } finally {
      if (controller === owner) controller = null;
      done();
    }
  };

  const restore = async (url: URL, target: EntryState, cached: Document | undefined, owner: AbortController) => {
    const done = startProgress(settings.progress && cached === undefined);
    try {
      let next = cached ?? null;
      let rest: Rest | null = null;
      if (next === null) {
        const outcome = await fetchPage(withoutHash(url), owner.signal);
        if (controller !== owner) return;
        const parsed = outcome.kind === "page" ? parse(outcome.html) : null;
        if (outcome.kind === "page") rest = outcome.rest;
        next = parsed === null ? null : await asShell(parsed, url, owner.signal);
        if (controller !== owner) return;
      }
      // Not ours to swap: the browser loads the entry its address bar already shows.
      if (next === null) {
        location.reload();
        return;
      }
      await show(next, url, positions.get(target.id) ?? target, owner, rest, done);
    } catch (error) {
      failed(error, owner, () => {
        location.reload();
      });
    } finally {
      if (controller === owner) controller = null;
      done();
    }
  };

  window.addEventListener("popstate", (event) => {
    // The position pending for the entry being left must not be written onto the one arriving.
    clearTimeout(scrollTimer);
    const url = new URL(location.href);
    const known = entryOf(event.state);
    const target = known ?? { ...newEntry(), x: scrollX, y: scrollY };
    if (known === null) history.replaceState(withEntry(history.state, target), "");
    if (samePage(url, shown)) {
      // A hash change on the page on screen: only the saved position is navigation's to restore.
      entry = target;
      const position = positions.get(target.id) ?? target;
      if (known !== null) scrollTo(position.x, position.y);
      return;
    }
    // Leaving the page on screen, which `entry` still describes: keep it for the way back.
    keep();
    const cached = restorable.take(target.id);
    entry = target;
    void restore(url, target, cached, begin());
  });

  document.addEventListener("click", (event) => {
    const link = linkOf(event.target);
    if (link === null) return;
    const url = linkTarget(linkFacts(link), clickFacts(event), location.href);
    if (url === null) return;
    event.preventDefault();
    // Following a link to the page on screen reloads it in place without a new history entry.
    void go(url, withoutHash(url) === withoutHash(shown) ? "replace" : "push");
  });

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (event.defaultPrevented || !(form instanceof HTMLFormElement)) return;
    const submitter = event.submitter;
    const url = formTarget(formFacts(form, submitter), new FormData(form, submitter), location.href);
    if (url === null) return;
    event.preventDefault();
    // Following a link to the page on screen reloads it in place without a new history entry.
    void go(url, withoutHash(url) === withoutHash(shown) ? "replace" : "push");
  });

  const prefetch = startPrefetch(settings, {
    has: (url) => prefetched.get(url) !== undefined || url === withoutHash(shown),
    fetch: (url) => {
      const request = new AbortController();
      const pending = fetchPage(url, request.signal);
      prefetched.set(url, pending);
      // A streamed page keeps its response open for the late content. Not clicked soon after its shell, it is let
      // go (the request too, so the server stops writing) and a later click fetches it again (decision 0802).
      // A failed prefetch is forgotten; the click then fetches (or loads fully) on its own.
      pending.then(
        (outcome) => {
          if (outcome.kind !== "page" || outcome.rest === null) return;
          setTimeout(() => {
            // Taken by the latest click: that navigation reads it (and cancels it when a newer one starts).
            if (claimed === pending) return;
            // Still waiting in the cache, or already dropped from it as the oldest: either way it is let go.
            if (prefetched.get(url) === pending) void prefetched.take(url);
            request.abort();
          }, PREFETCH_HOLD_MS);
        },
        () => undefined,
      );
    },
  });

  // Loaded as an SPA build's fallback for a deep link: show the shell of its pattern, keeping the URL (0508).
  // A failure leaves the fallback on screen; reloading would only load the fallback again.
  if (document.getElementById(SPA_TABLE) !== null) {
    const owner = begin();
    const here = new URL(location.href);
    void asShell(document, here, owner.signal)
      .then((shell) => (shell === null || shell === document ? undefined : show(shell, here, null, owner)))
      .catch((error: unknown) => {
        console.error("[whippet] could not load the page for this address:", error);
      })
      .finally(() => {
        if (controller === owner) controller = null;
      });
  }
}
