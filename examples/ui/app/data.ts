// Sample data for the gallery: countries for the combobox and people for the data tables.

/** One option of the country combobox. */
export interface Country {
  readonly value: string;
  readonly label: string;
}

/** Countries, for the combobox's own list and for the search route. */
export const COUNTRIES: readonly Country[] = [
  "Argentina",
  "Australia",
  "Austria",
  "Belgium",
  "Brazil",
  "Canada",
  "Chile",
  "Denmark",
  "Finland",
  "France",
  "Germany",
  "Iceland",
  "India",
  "Ireland",
  "Japan",
  "Kenya",
  "Mexico",
  "Netherlands",
  "New Zealand",
  "Norway",
  "Portugal",
  "Spain",
  "Sweden",
  "Switzerland",
].map((name) => ({ value: name.toLowerCase().replace(/ /g, "-"), label: name }));

/** One row of the people tables. */
export interface Person {
  readonly id: number;
  readonly name: string;
  readonly role: string;
  readonly age: number;
  // DataTable's `rows` are records of cells; without this index signature an interface does not fit them.
  readonly [cell: string]: string | number;
}

const NAMES = [
  "Ada",
  "Grace",
  "Linus",
  "Margaret",
  "Alan",
  "Barbara",
  "Ken",
  "Radia",
  "Tim",
  "Frances",
  "Edsger",
  "Hedy",
];
const ROLES = ["Engineer", "Designer", "Manager", "Analyst"];

/** Twenty-four people, so the table has three pages of ten. */
export const PEOPLE: readonly Person[] = Array.from({ length: 24 }, (_, index) => ({
  id: index + 1,
  name: `${NAMES[index % NAMES.length] ?? "Sam"} ${String(index + 1)}`,
  role: ROLES[index % ROLES.length] ?? "Engineer",
  age: 22 + ((index * 7) % 40),
}));

/** The tables' columns. */
export const PEOPLE_COLUMNS = [
  { key: "name", label: "Name", sortable: true },
  { key: "role", label: "Role", sortable: true },
  { key: "age", label: "Age", sortable: true, numeric: true },
];

/** What the server-side table asks for, as its `tablechange` event sends it. */
export interface TableQuery {
  readonly sort: string | null;
  readonly direction: "ascending" | "descending";
  readonly page: number;
  readonly query: string;
}

const SORT_KEYS = ["name", "role", "age"] as const;
type SortKey = (typeof SORT_KEYS)[number];
const isSortKey = (key: string | null): key is SortKey => SORT_KEYS.some((known) => known === key);

/**
 * One page of people for the server-side table: filtered, sorted and sliced as the table asked.
 *
 * @example
 * ```ts
 * peoplePage({ sort: "age", direction: "descending", page: 1, query: "" }, 10).rows.length; // 10
 * ```
 */
export function peoplePage(table: TableQuery, size: number): { rows: Person[]; total: number } {
  const needle = table.query.trim().toLowerCase();
  const kept = PEOPLE.filter((person) =>
    [person.name, person.role, String(person.age)].some((value) => value.toLowerCase().includes(needle)),
  );
  const key = table.sort;
  if (isSortKey(key)) {
    const sign = table.direction === "ascending" ? 1 : -1;
    kept.sort((a, b) => String(a[key]).localeCompare(String(b[key]), undefined, { numeric: true }) * sign);
  }
  return { rows: kept.slice((table.page - 1) * size, table.page * size), total: kept.length };
}
