import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("no-large-state", rules["no-large-state"], {
  valid: [
    "@server\n  state page = 1\n\np {page}",
    "@server\n  state form: t.Object({ name: t.String() }) = getSettings()\n\np {form.name}",
    "@server\n  state settings = getSettings()\n\np {settings}",
    "@client\n  state rows = listRows()\n\np {rows}",
  ],
  invalid: [
    {
      code: "@server\n  state orders = listOrders()\n\np {orders}",
      errors: [
        {
          messageId: "query",
          data: { name: "orders", callee: "listOrders" },
          suggestions: [
            {
              messageId: "useLoad",
              data: { name: "orders" },
              output: "@server\n  load orders = listOrders()\n\np {orders}",
            },
          ],
        },
      ],
    },
    {
      code: "@server\n  state rows: Row[] = await db.query(sql)\n\np {rows}",
      errors: [
        {
          messageId: "query",
          suggestions: [{ messageId: "useLoad", output: "@server\n  load rows = await db.query(sql)\n\np {rows}" }],
        },
      ],
    },
  ],
});
