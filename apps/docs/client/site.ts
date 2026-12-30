/**
 * Docs site script, not part of Whippet: theme toggle, copy buttons and search. Pages work without it;
 * the controls it drives start hidden and appear only when it runs.
 */
const THEME_KEY = "whippet-docs-theme";

interface SearchEntry {
  readonly title: string;
  readonly path: string;
  readonly text: string;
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

/** Scores a page by how many query words it contains, with title matches counting most. */
function score(entry: SearchEntry, words: readonly string[]): number {
  const title = entry.title.toLowerCase();
  const text = entry.text.toLowerCase();
  let total = 0;
  for (const word of words) {
    if (title.includes(word)) total += 10;
    else if (text.includes(word)) total += 1;
    else return 0;
  }
  return total;
}

function setupSearch(): void {
  const form = document.querySelector<HTMLFormElement>("#search");
  const input = document.querySelector<HTMLInputElement>("#search-input");
  const results = document.querySelector<HTMLUListElement>("#search-results");
  if (!form || !input || !results) return;
  form.hidden = false;
  let index: Promise<SearchEntry[]> | null = null;

  const show = async () => {
    index ??= fetch("/search.json").then((response) => response.json() as Promise<SearchEntry[]>);
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const entries = await index;
    results.replaceChildren();
    if (words.length === 0) {
      results.hidden = true;
      return;
    }
    const found = entries
      .map((entry) => ({ entry, score: score(entry, words) }))
      .filter((match) => match.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
    for (const { entry } of found) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = entry.path;
      link.textContent = entry.title;
      item.append(link);
      results.append(item);
    }
    if (found.length === 0) {
      const item = document.createElement("li");
      item.textContent = "No pages match.";
      results.append(item);
    }
    results.hidden = false;
  };

  input.addEventListener("input", () => void show());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    results.querySelector("a")?.click();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && document.activeElement?.tagName !== "INPUT") {
      event.preventDefault();
      input.focus();
    }
    if (event.key === "Escape" && document.activeElement === input) {
      input.value = "";
      results.hidden = true;
    }
  });
}

setupTheme();
setupCopyButtons();
setupSearch();

// A module, so its names stay out of the global scope shared with the other script.
export {};
