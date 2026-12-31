/**
 * A stand-in framework core for the `whippet dev` proxy tests (decision 0428): `/` is a page, `/stream` an event
 * stream that stays quiet longer than Bun's idle timeout, and `/ws` a WebSocket that echoes what it receives with
 * the handshake headers it saw.
 */
import { Elysia, type AnyElysia } from "elysia";

export function loadConfig(root: string): Promise<{ root: string }> {
  return Promise.resolve({ root });
}

export function createApp(): Promise<AnyElysia> {
  const encoder = new TextEncoder();
  const app = new Elysia()
    .get("/", () => new Response("<p>page</p>", { headers: { "content-type": "text/html" } }))
    .post("/stream", ({ request, server }) => {
      server?.timeout(request, 0);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode("event: first\ndata: 1\n\n"));
          timer = setTimeout(() => {
            controller.enqueue(encoder.encode("event: late\ndata: 2\n\n"));
          }, 11_000);
        },
        cancel() {
          clearTimeout(timer);
        },
      });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    })
    .ws("/ws", {
      open(ws) {
        const headers = ws.data.headers;
        ws.send(JSON.stringify({ host: headers.host, origin: headers.origin, cookie: headers.cookie }));
      },
      message(ws, message) {
        if (message === "bye") ws.close(4001, "asked to");
        else ws.send(typeof message === "string" ? message : JSON.stringify(message));
      },
    });
  return Promise.resolve(app);
}
