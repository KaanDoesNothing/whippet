/**
 * Fetching pages before they are clicked (decision 0314): on hover or keyboard focus after a short pause, on the
 * press of the pointer, and, where asked, when a link scrolls into view. Only links a click would navigate in
 * place qualify (same origin, GET, no `download`, no `target`, no `data-reload`), so a prefetch never has a side
 * effect a click would not have had. Nothing is prefetched when the visitor asked the browser to save data.
 */
import { prefetchTarget } from "./eligible";
import { linkFacts, linkOf, linkPrefetch } from "./links";
import type { NavigationSettings } from "./settings";

/** Hover (or focus) this long before a link is prefetched; shorter passes are the pointer crossing the page. */
export const HOVER_DELAY_MS = 65;

/** Where prefetched pages go. */
export interface PrefetchStore {
  /** Whether `url` (without hash) is cached already or on screen. */
  readonly has: (url: string) => boolean;
  /** Fetches `url` (without hash) and keeps it. */
  readonly fetch: (url: string) => void;
}

/** What the prefetcher exposes to navigation. */
export interface Prefetcher {
  /** Looks for links to watch in the page on screen; called after every swap. */
  readonly refresh: () => void;
}

/** Whether the visitor's browser asks sites to save data. */
function savingData(): boolean {
  const connection: unknown = Reflect.get(navigator, "connection");
  return typeof connection === "object" && connection !== null && Reflect.get(connection, "saveData") === true;
}

/**
 * Starts prefetching for the page.
 *
 * @example
 * ```ts
 * const prefetcher = startPrefetch(settings, { has, fetch });
 * prefetcher.refresh(); // after a swap
 * ```
 */
export function startPrefetch(settings: NavigationSettings, store: PrefetchStore): Prefetcher {
  const off = settings.cache === 0 || savingData();

  const prefetch = (link: HTMLAnchorElement | HTMLAreaElement) => {
    const url = prefetchTarget(linkFacts(link), location.href);
    if (url === null) return;
    url.hash = "";
    if (!store.has(url.href)) store.fetch(url.href);
  };
  /** Whether hovering, focusing or pressing `link` prefetches it. */
  const onIntent = (link: Element) => {
    const own = linkPrefetch(link);
    return own === null ? settings.prefetch !== false : own !== false;
  };
  const onView = (link: Element) => {
    const own = linkPrefetch(link);
    return own === "viewport" || (own === null && settings.prefetch === "viewport");
  };

  if (off) return { refresh: () => undefined };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const intent = (event: Event) => {
    const link = linkOf(event.target);
    if (link === null || !onIntent(link)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      prefetch(link);
    }, HOVER_DELAY_MS);
  };
  const cancel = () => {
    clearTimeout(timer);
  };
  document.addEventListener("mouseover", intent, { passive: true });
  document.addEventListener("focusin", intent);
  document.addEventListener("mouseout", cancel, { passive: true });
  document.addEventListener("focusout", cancel);
  // A press comes 100 ms or more before its click; fetching then helps even where nothing hovers (touch).
  document.addEventListener(
    "pointerdown",
    (event) => {
      const link = linkOf(event.target);
      if (link !== null && event.button === 0 && onIntent(link)) prefetch(link);
    },
    { passive: true },
  );

  if (typeof IntersectionObserver !== "function") return { refresh: () => undefined };
  const observer = new IntersectionObserver((entries) => {
    for (const item of entries) {
      if (!item.isIntersecting) continue;
      observer.unobserve(item.target);
      const link = linkOf(item.target);
      if (link !== null) prefetch(link);
    }
  });
  const refresh = () => {
    observer.disconnect();
    for (const link of document.querySelectorAll("a[href], area[href]")) if (onView(link)) observer.observe(link);
  };
  refresh();
  return { refresh };
}
