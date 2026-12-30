import type { SessionStore, StoredSession } from "whippet-lang/session";

// Keys are already the SHA-256 hash of the cookie's token, so the store never holds a usable token.
const rows = new Map<string, string>();

export const store: SessionStore = {
  get: (id) => {
    const row = rows.get(id);
    return row === undefined ? null : (JSON.parse(row) as StoredSession); // JSON.parse returns any
  },
  set: (id, session) => {
    rows.set(id, JSON.stringify(session));
  },
  delete: (id) => {
    rows.delete(id);
  },
};
