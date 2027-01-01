import { Elysia } from "elysia";

export default new Elysia().get("/from-server-file", () => "server file");
