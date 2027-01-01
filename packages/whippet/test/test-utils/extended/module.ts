import { Elysia } from "elysia";
import { defineModule } from "../../../src/modules/define";

export default defineModule({
  meta: { name: "extended-test" },
  setup(_options, whippet) {
    whippet.addPlugin(new Elysia().get("/from-module", () => "module"));
  },
});
