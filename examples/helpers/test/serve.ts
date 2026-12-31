// Started by ./server.ts in this folder, so bunfig.toml registers the loader with this example as its root.
import { serveHelpersExample } from "./server";

const server = await serveHelpersExample();
console.log(server.url);
