/**
 * A stand-in for the framework core in CLI tests: `/` renders `app/pages/index.whip` of the project, `/data.json`
 * answers JSON. The page is imported when the app is created, like the real file routes.
 */
import { Elysia, type AnyElysia } from "elysia";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { htmlResponse, renderPage } from "../../../src/server/render";
import type { Component, UnknownProps } from "../../../src/index";

interface Config {
  readonly root: string;
  readonly title?: string;
}

export async function loadConfig(root: string): Promise<Config> {
  const file = join(root, "whippet.config.ts");
  if (!existsSync(file)) return { root };
  // The test projects write this config with exactly this shape.
  const module = (await import(pathToFileURL(file).href)) as { default: { title: string } };
  return { root, ...module.default };
}

export async function createApp(config: Config, options: { root: string; dev?: boolean }): Promise<AnyElysia> {
  // Every .whip module default-exports a component (whip-modules.d.ts).
  const module = (await import(pathToFileURL(join(options.root, "app", "pages", "index.whip")).href)) as {
    default: Component<UnknownProps>;
  };
  if (config.root !== options.root) throw new Error("The config belongs to another project.");
  return new Elysia()
    .get("/", async () => htmlResponse(await renderPage(module.default, {}, {})))
    .get("/data.json", () => ({
      dev: options.dev ?? false,
      ...(config.title === undefined ? {} : { title: config.title, env: Bun.env.NODE_ENV }),
    }))
    .get("/exit", () => {
      // Lets the dev tests see a crash of the running app.
      setTimeout(() => process.exit(3), 10);
      return "bye";
    })
    .get("/fragment", () => htmlResponse("<p>fragment</p>"))
    .post(
      "/echo",
      async ({ request }) =>
        new Response(await request.text(), { headers: { "x-host": request.headers.get("host") ?? "" } }),
    );
}
