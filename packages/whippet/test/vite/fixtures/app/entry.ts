// Server entry the tests load through Vite's SSR module runner.
import { render } from "whippet-lang/vite";
import Page from "./Page.whip";

export const renderPage = (name: string) => render(Page, { name });
