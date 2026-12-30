// Counts `ping` events seen by the client component on /pings (decision 0272), kept for the tab.
import { store } from "whippet-lang/client";

export const pings = store("pings", { count: 0 }, { persist: "session" });
