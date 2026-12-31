/**
 * The dashboard's made-up data: payments for the data table, customers for the paged table, and the commands of
 * the command menu.
 */

/** One payment row; the index signature lets it fit DataTable's `rows` (decision 0526). */
export interface Payment {
  readonly [column: string]: string | number;
  readonly id: string;
  readonly email: string;
  readonly status: string;
  readonly amount: number;
}

const STATUSES = ["success", "processing", "pending", "failed"] as const;
const NAMES = ["ken", "abe", "monserrat", "silas", "carmella", "jason", "aiko", "luis", "maya", "noor", "olaf", "pia"];

/** Twenty-four payments, the same on every run. */
export const PAYMENTS: readonly Payment[] = Array.from({ length: 24 }, (_, index) => ({
  id: `pay-${String(index + 1).padStart(3, "0")}`,
  email: `${NAMES[index % NAMES.length] ?? "user"}${String(index)}@example.com`,
  status: STATUSES[index % STATUSES.length] ?? "pending",
  amount: 100 + ((index * 137) % 900),
}));

/** The data table's columns. */
export const PAYMENT_COLUMNS = [
  { key: "id", label: "Payment", sortable: true },
  { key: "email", label: "Email", sortable: true },
  { key: "status", label: "Status", sortable: true },
  { key: "amount", label: "Amount (USD)", sortable: true, numeric: true },
] as const;

/** A customer of the paged table. */
export interface Customer {
  readonly name: string;
  readonly email: string;
  readonly plan: "Free" | "Pro" | "Team";
}

/** Thirty customers, five per page. */
export const CUSTOMERS: readonly Customer[] = Array.from({ length: 30 }, (_, index) => ({
  name: `Customer ${String(index + 1)}`,
  email: `customer${String(index + 1)}@example.com`,
  plan: index % 5 === 0 ? "Team" : index % 2 === 0 ? "Pro" : "Free",
}));

/** Customers per page. */
export const PAGE_SIZE = 5;

/** The command menu: pages navigate; the theme commands are handled in the layout. */
export const COMMANDS = [
  { id: "dashboard", label: "Dashboard", href: "/", group: "Pages" },
  { id: "settings", label: "Settings", href: "/settings", group: "Pages" },
  { id: "components", label: "Components", href: "/components", group: "Pages" },
  { id: "dark", label: "Dark theme", group: "Theme", keywords: "color mode night" },
  { id: "light", label: "Light theme", group: "Theme", keywords: "color mode day" },
] as const;
