// GET /api/greeting: what the report's client component fetches. The page fetches it on the server, in process, and
// hands the browser the result, so the browser never asks for it on a first render (decisions 0503 and 0776).
export function GET() {
  return { text: "Hello from the server" };
}
