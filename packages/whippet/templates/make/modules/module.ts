/**
 * The module `__name__` (decision 0430). Add it to `modules` in whippet.config.ts:
 * `modules: ["./modules/__name__.ts"]`.
 */
import { defineModule } from "whippet-lang/modules";

/** Options of the module. */
export interface __Name__Options {
  readonly enabled: boolean;
}

export default defineModule<__Name__Options>({
  meta: { name: "__name__" },
  defaults: { enabled: true },
  setup(options, whippet) {
    if (!options.enabled) return;
    whippet.addHead({ meta: [{ name: "__name__", content: "on" }] });
  },
});
