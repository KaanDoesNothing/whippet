// GET /api/quote: a slow answer, cached by the route rule in whippet.config.ts.
import { storage } from "whippet-lang/storage";

const QUOTES = ["Simple things should be simple.", "Make it work, make it right, make it fast."];

export async function GET() {
  await Bun.sleep(20); // stands in for a slow upstream API
  const served = ((await storage().get<number>("quotes-served")) ?? 0) + 1;
  await storage().set("quotes-served", served);
  return { quote: QUOTES[served % QUOTES.length], served };
}
