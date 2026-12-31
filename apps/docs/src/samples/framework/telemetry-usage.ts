// app/api/orders/import.ts
import { defineRoute } from "whippet-lang/app";
import { counter, span } from "whippet-lang/telemetry";

const imported = counter("shop.orders.imported", { description: "Orders imported from CSV" });

export const POST = defineRoute({
  handler: async ({ request }) => {
    const text = await request.text();
    // A child of this request's span; its time shows in the trace next to the queries it runs.
    const rows = await span("parse orders", { "shop.bytes": text.length }, () => text.split("\n").slice(1));
    imported.add(rows.length);
    return { imported: rows.length };
  },
});
