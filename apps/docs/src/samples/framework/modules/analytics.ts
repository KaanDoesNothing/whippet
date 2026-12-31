import { join } from "node:path";
import { defineModule } from "whippet-lang/modules";

declare module "whippet-lang/modules" {
  interface ModuleConfig {
    analytics?: { id?: string };
  }
}

export default defineModule<{ id: string }>({
  meta: { name: "analytics", configKey: "analytics" },
  defaults: { id: "dev" },
  setup(options, whippet) {
    whippet.addHead({ meta: [{ name: "analytics-id", content: options.id }] });
    whippet.addApiRoute({ path: "/api/beacon", file: join(import.meta.dir, "beacon.ts") });
    whippet.hook("build:done", ({ outdir }) => {
      console.log(`analytics: built into ${outdir}`);
    });
  },
});
