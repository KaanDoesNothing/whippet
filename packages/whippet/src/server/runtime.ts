/**
 * `whippet-lang/runtime`: the helpers compiled `.whip` modules import as `$w`.
 *
 * This is an internal entry used only by generated code; it is not documented as public API (decision 0003).
 * Everything here is pure and synchronous except component rendering.
 */
export { escape, raw, toText as str } from "./escape";
export { AttrText, Spread, attr, attrs, classAttr, lit, spread, styleAttr, text } from "./attributes";
export type { AttrEntry } from "./attributes";
export { json } from "./json";
export { forward, up } from "./forward";
export { isVoid, tag } from "./tag";
export { selected } from "./select";
export { BLOCKED_URL, isSafeUrl } from "./url";
export { children, component, isComponent, renderComponent, slot } from "./component";
export type { Component, ComponentDefinition, Content, RenderContext, RenderOptions, Resolved } from "./component";
export { content, parts, rest } from "./parts";
export type { Collector, Part, PartOf } from "./parts";
export { route, routeData } from "./route";
export type { PageRoute, RouteDefinition, RouteInput } from "./route";
export { head } from "./head";
export { awaitBlock } from "./defer";
export { fetchData } from "./fetch";
export type { FetchResult } from "./fetch";
export { stylesheet } from "./styles";
export type { StyleNode, Stylesheet } from "./styles";
export { failure, isFailure } from "../live/types";
export type { FieldErrors, Failure, LiveAction, LiveDefinition, LiveEnv } from "../live/types";
