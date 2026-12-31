/** Reacts to `__event__`. Pass `{ queue: true }` as the third argument to run it as a job instead. */
import { defineListener } from "whippet-lang/events";
import { log } from "whippet-lang/log";
import { __eventCamel__ } from "../events/__event__";

export default defineListener(__eventCamel__, ({ id }) => {
  log.info("__name__ heard __event__", { id });
});
