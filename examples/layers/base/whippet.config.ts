import type { WhippetConfig } from "whippet-lang/config";

// A layer's config needs no secret: only the project's is used. It merges under the project's config.
export default {
  head: { meta: [{ name: "generator", content: "Whippet layers example" }] },
} satisfies Partial<WhippetConfig>;
