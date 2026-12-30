import { Elysia, t } from "elysia";
import { whippet } from "whippet-lang/elysia";
import { currentUser, requireUser, signIn, signOut } from "./auth";
import { seed, type User } from "./db";
import AdminLayout from "./views/AdminLayout.whip";
import Dashboard from "./views/Dashboard.whip";
import Login from "./views/Login.whip";
import Orders from "./views/Orders.whip";
import Settings from "./views/Settings.whip";
import Users from "./views/Users.whip";

declare module "whippet-lang" {
  interface Context {
    user: User | null;
  }
}

await seed();

const secret = Bun.env.WHIPPET_SECRET;
if (!secret) throw new Error("Set WHIPPET_SECRET to at least 32 random bytes");

const app = new Elysia()
  .use(
    whippet({
      secret,
      context: ({ cookie }) => ({ user: currentUser(cookie.session?.value as string | undefined) }),
      // Binds signed snapshots to one user, so they cannot be used from another account.
      identity: (ctx) => ctx.user?.id.toString() ?? "guest",
    }),
  )
  .get("/admin.css", () => Bun.file(new URL("./admin.css", import.meta.url)))
  .get("/", ({ redirect }) => redirect("/admin"))
  .get("/login", ({ render }) => render(Login, { error: null }))
  .post(
    "/login",
    async ({ body, cookie, redirect, render }) => {
      const token = await signIn(body.email, body.password);
      if (!token) return render(Login, { error: "Wrong email or password." }, { status: 401 });
      cookie.session?.set({
        value: token,
        httpOnly: true,
        sameSite: "lax",
        secure: Bun.env.NODE_ENV === "production",
        path: "/",
        maxAge: 8 * 60 * 60,
      });
      return redirect("/admin", 303);
    },
    { body: t.Object({ email: t.String({ maxLength: 254 }), password: t.String({ maxLength: 200 }) }) },
  )
  .post("/logout", ({ cookie, redirect }) => {
    signOut(cookie.session?.value as string | undefined);
    cookie.session?.remove();
    return redirect("/login", 303);
  })
  .group("/admin", (admin) =>
    admin
      .get("/", ({ render, whippet }) =>
        render(Dashboard, {}, { layout: AdminLayout, layoutProps: { title: "Overview", user: requireUser(whippet) } }),
      )
      .get("/users", ({ render, whippet }) =>
        render(Users, {}, { layout: AdminLayout, layoutProps: { title: "Users", user: requireUser(whippet) } }),
      )
      .get("/orders", ({ render, whippet }) =>
        render(Orders, {}, { layout: AdminLayout, layoutProps: { title: "Orders", user: requireUser(whippet) } }),
      )
      .get("/settings", ({ render, whippet }) =>
        render(Settings, {}, { layout: AdminLayout, layoutProps: { title: "Settings", user: requireUser(whippet) } }),
      ),
  )
  .listen(Number(Bun.env.PORT ?? 3000));

console.log(`Admin running at ${app.server?.url}`);
export type App = typeof app;
