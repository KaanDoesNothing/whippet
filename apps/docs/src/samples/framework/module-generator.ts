// modules/reports.ts: adds `whippet make report <name>`.
import { defineModule } from "whippet-lang/modules";

export default defineModule({
  meta: { name: "reports" },
  setup(_options, whippet) {
    whippet.hook("make:generators", ({ generators }) => {
      generators.push({
        kind: "report",
        description: "A weekly report in app/reports",
        files: ({ name }) => [
          { path: `app/reports/${name}.ts`, contents: `export const title = ${JSON.stringify(name)};\n` },
        ],
        next: () => "Schedule it in whippet.config.ts under scheduledTasks.",
      });
    });
  },
});
