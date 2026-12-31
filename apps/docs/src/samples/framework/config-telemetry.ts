// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  telemetry: {
    serviceName: "shop",
    // An OpenTelemetry Collector, Jaeger, Grafana Tempo or a hosted backend that takes OTLP/HTTP.
    endpoint: Bun.env.OTEL_COLLECTOR ?? "http://localhost:4318",
    headers: { "x-api-key": Bun.env.TRACING_KEY ?? "" },
    // Binary OTLP, gzipped: smaller requests than the default JSON.
    protocol: "http/protobuf",
    compression: "gzip",
    // Keep one new trace in five; a request that arrives sampled stays sampled.
    sampleRate: 0.2,
    metrics: {
      // GET /_whippet/metrics for Prometheus, with this bearer token.
      endpoint: true,
      token: Bun.env.METRICS_TOKEN,
    },
  },
});
