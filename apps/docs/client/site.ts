/**
 * Docs site script, not part of Whippet: theme toggle, copy buttons, search and the "On this page" highlight.
 * Pages work without it: the controls that need it start hidden, and the search box falls back to the search
 * page, which lists every page.
 */
const THEME_KEY = "whippet-docs-theme";

/** Mirrors `SearchEntry` in lib/search.ts; the build writes it, this script only reads it. */
interface SearchEntry {
  readonly title: string;
  readonly path: string;
  readonly section: string;
  readonly headings: readonly { readonly id: string; readonly text: string }[];
  readonly text: string;
}

interface Match {
  readonly entry: SearchEntry;
  readonly score: number;
  /** The heading that matched, when the title did not: the result links straight to it. */
  readonly heading: { readonly id: string; readonly text: string } | null;
}

function setupTheme(): void {
  const button = document.querySelector<HTMLButtonElement>("#theme-toggle");
  if (!button) return;
  const sync = () => {
    const dark = document.documentElement.classList.contains("dark");
    button.setAttribute("aria-pressed", String(dark));
  };
  button.hidden = false;
  sync();
  button.addEventListener("click", () => {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
    } catch {
      // Storage blocked: the choice lasts for this page only.
    }
    sync();
  });
}

function setupCopyButtons(): void {
  for (const block of document.querySelectorAll<HTMLElement>(".code")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy";
    button.textContent = "Copy";
    button.addEventListener("click", () => {
      const text = block.querySelector("pre")?.textContent ?? "";
      navigator.clipboard.writeText(text).then(
        () => {
          button.textContent = "Copied";
        },
        () => {
          button.textContent = "Copy failed";
        },
      );
      setTimeout(() => {
        button.textContent = "Copy";
      }, 2000);
    });
    block.append(button);
  }
}

/** Scores a page: every word must appear; title matches count most, then headings, then text. */
function score(entry: SearchEntry, words: readonly string[]): Match | null {
  const title = entry.title.toLowerCase();
  const text = entry.text.toLowerCase();
  let total = 0;
  let heading: Match["heading"] = null;
  for (const word of words) {
    const inHeading = entry.headings.find((h) => h.text.toLowerCase().includes(word));
    if (title.includes(word)) total += title.startsWith(word) ? 14 : 10;
    else if (inHeading) {
      total += 5;
      heading ??= inHeading;
    } else if (text.includes(word)) total += 1;
    else return null;
  }
  return { entry, score: total, heading };
}

/** A short piece of the page text around the first matching word, with every match marked. */
function snippet(text: string, words: readonly string[]): HTMLElement {
  const lower = text.toLowerCase();
  const at = Math.max(0, Math.min(...words.map((word) => lower.indexOf(word)).filter((i) => i >= 0)));
  const start = Math.max(0, at - 50);
  const piece = (start > 0 ? "…" : "") + text.slice(start, start + 140) + (start + 140 < text.length ? "…" : "");
  const out = document.createElement("span");
  out.className = "mt-0.5 block text-xs leading-5 text-zinc-600 dark:text-zinc-400";
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  for (const [i, part] of piece.split(pattern).entries()) {
    if (i % 2 === 1) {
      const mark = document.createElement("mark");
      mark.className = "rounded-sm bg-amber-100 text-zinc-950 dark:bg-amber-900 dark:text-white";
      mark.textContent = part;
      out.append(mark);
    } else out.append(part);
  }
  return out;
}

function resultItem(match: Match, words: readonly string[]): HTMLLIElement {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = match.heading ? `${match.entry.path}#${match.heading.id}` : match.entry.path;
  link.className =
    "block rounded-lg px-3 py-2 hover:bg-zinc-100 focus:bg-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800";
  const where = document.createElement("span");
  where.className = "block text-xs font-medium text-brand-700 dark:text-brand-300";
  where.textContent = match.heading ? `${match.entry.section} › ${match.entry.title}` : match.entry.section;
  const title = document.createElement("span");
  title.className = "block font-medium text-zinc-950 dark:text-white";
  title.textContent = match.heading ? match.heading.text : match.entry.title;
  link.append(where, title, snippet(match.entry.text, words));
  item.append(link);
  return item;
}

let index: Promise<SearchEntry[]> | null = null;
const loadIndex = () => (index ??= fetch("/search.json").then((response) => response.json() as Promise<SearchEntry[]>));

async function search(query: string): Promise<{ words: string[]; found: Match[] }> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { words, found: [] };
  const found = (await loadIndex())
    .map((entry) => score(entry, words))
    .filter((match): match is Match => match !== null)
    .sort((a, b) => b.score - a.score);
  return { words, found };
}

function empty(text: string): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "px-3 py-2 text-zinc-600 dark:text-zinc-400";
  item.textContent = text;
  return item;
}

function setupSearch(): void {
  const form = document.querySelector<HTMLFormElement>("#search");
  const input = document.querySelector<HTMLInputElement>("#search-input");
  const results = document.querySelector<HTMLUListElement>("#search-results");
  if (!form || !input || !results) return;
  const key = document.querySelector<HTMLElement>("#search-key");
  if (key) key.hidden = false;

  const show = async () => {
    const { words, found } = await search(input.value);
    results.replaceChildren();
    if (words.length === 0) {
      results.hidden = true;
      return;
    }
    for (const match of found.slice(0, 8)) results.append(resultItem(match, words));
    if (found.length === 0) results.append(empty("No pages match."));
    results.hidden = false;
  };
  const close = () => {
    results.hidden = true;
  };

  input.addEventListener("input", () => void show());
  input.addEventListener("focus", () => {
    void loadIndex();
    if (input.value) void show();
  });
  form.addEventListener("submit", (event) => {
    const first = results.querySelector("a");
    if (!first) return; // No results yet: let the form open the search page.
    event.preventDefault();
    first.click();
  });
  // Arrow keys move between results; Tab works too.
  form.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const links = [...results.querySelectorAll("a")];
    if (links.length === 0) return;
    event.preventDefault();
    // -1 while focus is still in the box.
    const current = links.findIndex((link) => link === document.activeElement);
    const next = event.key === "ArrowDown" ? current + 1 : current - 1;
    if (next < 0) input.focus();
    else links[Math.min(next, links.length - 1)]?.focus();
  });
  document.addEventListener("click", (event) => {
    if (event.target instanceof Node && !form.contains(event.target)) close();
  });
  document.addEventListener("keydown", (event) => {
    const typing = document.activeElement instanceof HTMLInputElement;
    if (event.key === "/" && !typing) {
      event.preventDefault();
      input.focus();
    }
    if (event.key === "Escape" && form.contains(document.activeElement)) {
      input.value = "";
      close();
      input.focus();
    }
  });
}

/** On the search page, shows every result for `?q=`. */
async function setupSearchPage(): Promise<void> {
  const section = document.querySelector<HTMLElement>("#search-page");
  const list = document.querySelector<HTMLOListElement>("#search-page-results");
  const title = document.querySelector<HTMLElement>("#search-page-title");
  const query = new URLSearchParams(location.search).get("q")?.trim() ?? "";
  if (!section || !list || !title || !query) return;
  const input = document.querySelector<HTMLInputElement>("#search-input");
  if (input) input.value = query;
  const { words, found } = await search(query);
  title.textContent = `${String(found.length)} ${found.length === 1 ? "result" : "results"} for “${query}”`;
  list.replaceChildren(...found.slice(0, 50).map((match) => resultItem(match, words)));
  if (found.length === 0) list.append(empty("No pages match. Try fewer or shorter words."));
  section.hidden = false;
}

/** Marks the "On this page" link of the section being read. */
function setupTocHighlight(): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>("#toc a")];
  if (links.length === 0 || !("IntersectionObserver" in window)) return;
  const headings = links
    .map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))))
    .filter((heading): heading is HTMLElement => heading !== null);
  const visible = new Set<Element>();
  const update = () => {
    // The first heading on screen, or else the last one scrolled past.
    const current =
      headings.find((h) => visible.has(h)) ??
      [...headings].reverse().find((h) => h.getBoundingClientRect().top < 0) ??
      headings[0];
    for (const link of links) {
      link.setAttribute("aria-current", String(link.hash === `#${current?.id ?? ""}`));
    }
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      update();
    },
    { rootMargin: "-56px 0px -60% 0px" },
  );
  for (const heading of headings) observer.observe(heading);
}

setupTheme();
setupCopyButtons();
setupSearch();
void setupSearchPage();
setupTocHighlight();

// A module, so its names stay out of the global scope shared with the other script.
export {};
