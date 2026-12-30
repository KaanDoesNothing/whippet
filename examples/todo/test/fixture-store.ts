// A shared store for the client fixture (decision 0009), persisted for the tab like a cart would be.
import { store } from "whippet-lang/client";

export const cart = store("fixture-cart", { count: 0 }, { persist: "session" });
