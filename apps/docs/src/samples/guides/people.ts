// People for the tables guide: filtering, sorting and paging happen here, on the server, never in the browser.
export interface Person {
  readonly id: number;
  readonly name: string;
  readonly city: string;
}

export type SortKey = "name" | "city";

export interface PersonPage {
  readonly rows: Person[];
  readonly page: number;
  readonly pages: number;
  readonly total: number;
}

const people: Person[] = [
  { id: 1, name: "Ada Lovelace", city: "London" },
  { id: 2, name: "Grace Hopper", city: "New York" },
  { id: 3, name: "Alan Turing", city: "Manchester" },
];

const PAGE_SIZE = 20;

export function listPeople(query: { q: string; sort: SortKey; descending: boolean; page: number }): PersonPage {
  const q = query.q.trim().toLowerCase();
  const matching = people
    .filter((person) => q === "" || person.name.toLowerCase().includes(q) || person.city.toLowerCase().includes(q))
    .sort((a, b) => a[query.sort].localeCompare(b[query.sort]) * (query.descending ? -1 : 1));
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  // A page past the end, after a search narrowed the list, shows the last page instead of nothing.
  const page = Math.min(query.page, pages);
  return { rows: matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page, pages, total: matching.length };
}
