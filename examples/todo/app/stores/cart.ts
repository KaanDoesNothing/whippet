// A shared client store (decision 0009): one instance per page, kept for the tab, never sent to the server.
import { store } from "whippet-lang/client";

export const cart = store("cart", { items: [] as string[] }, { persist: "session" });
