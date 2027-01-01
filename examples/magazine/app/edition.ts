/**
 * Which edition is being built or served. `MAGAZINE_STATIC=1 whippet build --static` makes the static edition,
 * for a host without a server: no form posts, and the feeds and search index are written after the build by
 * scripts/static-files.ts. Every other build and `whippet dev` is the full edition.
 */
export const staticEdition = Bun.env.MAGAZINE_STATIC === "1";

/** Where readers write in the static edition, which has no form to post. Invented. */
export const DESK_ADDRESS = "desk@magazine.example.com";
