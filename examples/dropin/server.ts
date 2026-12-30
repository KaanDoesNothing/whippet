import { app } from "./app";

app.listen(Number(Bun.env.PORT ?? 3000));
console.log(`Listening on ${app.server?.url.href ?? "?"}`);
