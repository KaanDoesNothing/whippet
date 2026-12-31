// The server entry: picks the page for a path and renders it. Vite loads it through its SSR module runner in
// development; `vite build --ssr` bundles it for production.
import { render, type RenderResult } from "whippet-lang/vite";
import Home from "./pages/Home.whip";
import NotFound from "./pages/NotFound.whip";

/** The rendered page for `pathname`, and its status. */
export async function renderRoute(pathname: string): Promise<RenderResult & { status: number }> {
  if (pathname === "/") return { ...(await render(Home, { name: "Vite" })), status: 200 };
  return { ...(await render(NotFound, {})), status: 404 };
}
