/**
 * Docs site script, not part of Whippet. Loaded in <head> before the page paints, so a reader who chose a
 * theme never sees the other one flash. "system" follows the operating system setting.
 */
const THEME_KEY = "whippet-docs-theme";

function storedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    // Storage can be blocked (private windows, strict settings); fall back to the system setting.
    return null;
  }
}

const stored = storedTheme();
const dark = stored === "dark" || (stored !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
document.documentElement.classList.toggle("dark", dark);

// A module, so its names stay out of the global scope shared with the other script.
export {};
