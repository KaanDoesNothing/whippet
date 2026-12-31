// app/api/quote.ts
import { SpanStatusCode, trace } from "@opentelemetry/api";
import { defineRoute } from "whippet-lang/app";

// What a library does: take a tracer once, by its own name and version.
const tracer = trace.getTracer("shipping-rates", "1.4.0");

export const GET = defineRoute({
  // A child of this request's span, in the same trace as Whippet's own spans.
  handler: () =>
    tracer.startActiveSpan("quote shipping", async (span) => {
      try {
        span.setAttribute("shipping.carriers", 3);
        return { cents: await Promise.resolve(1250) };
      } catch (error) {
        span.recordException(error instanceof Error ? error : String(error));
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    }),
});
