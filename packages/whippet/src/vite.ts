/**
 * Vite support, published as `whippet-lang/vite` (decisions 0470 to 0479): the Vite plugin for `.whip` and `.md`
 * files, server rendering for a Vite app, and the error overlay page for failed server renders.
 */
export { CLIENT_MODULE, clientEntrySource, whippetPlugin } from "./vite/plugin";
export type { WhippetViteOptions } from "./vite/plugin";
export { overlayPage, viteCompileError, ViteCompileError } from "./vite/errors";
export { render } from "./vite/render";
export type { RenderOptions, RenderResult } from "./vite/render";
