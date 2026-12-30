// app/api/admin/_middleware.ts: runs before every route under /api/admin
import { defineMiddleware } from "whippet-lang/app";
import { currentRole } from "../../db";

export default defineMiddleware(({ session }) => {
  const role = session.data === null ? undefined : currentRole(session.data);
  if (role !== "admin") return Response.json({ status: 403, error: "Admins only." }, { status: 403 });
});
