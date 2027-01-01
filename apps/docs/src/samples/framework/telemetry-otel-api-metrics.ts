// app/api/checkout.ts
import { metrics, propagation } from "@opentelemetry/api";
import { defineRoute } from "whippet-lang/app";

// Take the meter when the work runs: the API hands out a meter that records nothing before Whippet has registered.
const meter = () => metrics.getMeter("shipping-rates", "1.4.0");

export const POST = defineRoute({
  handler: () => {
    // A counter of the library's scope: on /_whippet/metrics as `quotes_given_total{otel_scope_name="shipping-rates",...}`.
    meter().createCounter("quotes.given", { description: "Shipping quotes given" }).add(1, { "shipping.zone": "eu" });
    // Baggage the caller sent in the `baggage` header; Whippet's `fetch` passes it on, never into span attributes.
    const tenant = propagation.getActiveBaggage()?.getEntry("tenant")?.value ?? "none";
    return { tenant };
  },
});
