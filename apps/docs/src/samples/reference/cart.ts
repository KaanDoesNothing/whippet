import { store } from "whippet-lang/client";

// One cart per page, shared by every component that names it on a `store` line, kept across reloads of the tab.
export const cart = store("cart", { items: [] as string[] }, { persist: "session" });
