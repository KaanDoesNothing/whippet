/**
 * Which edition is being built or served. `whippet build --static --without-server` makes the static edition, for
 * a host without a server: the form routes are left out (decision 0920), so the contact and newsletter pages offer
 * an email address instead of a form that could not be sent. `WHIPPET_STATIC` is `"1"` while that build
 * prerenders; every other build and `whippet dev` is the full edition.
 */
export const staticEdition = Bun.env.WHIPPET_STATIC === "1";

/** Where readers write in the static edition, which has no form to post. Invented. */
export const DESK_ADDRESS = "desk@magazine.example.com";
