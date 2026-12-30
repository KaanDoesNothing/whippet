/**
 * Hand-built syntax trees for code generation tests, matching what the parser produces for the source in
 * each comment.
 */
import { attr, code, el, file, prop, props, SPAN, text } from "./build";

/**
 * examples/admin/views/Login.whip from the brief.
 *
 * ```pug
 * @props
 *   error: string | null
 *
 * @doctype
 * html(lang="en")
 *   head
 *     meta(charset="utf-8")
 *     meta(name="viewport" content="width=device-width, initial-scale=1")
 *     title Log in · Admin
 *     link(rel="stylesheet" href="/admin.css")
 *   body.login
 *     // A plain form: logging in works without JavaScript.
 *     form.panel(method="post" action="/login")
 *       h1 Log in
 *       @if error
 *         p.error(role="alert") {error}
 *       label
 *         | Email
 *         input(name="email" type="email" autocomplete="username" required autofocus)
 *       label
 *         | Password
 *         input(name="password" type="password" autocomplete="current-password" required)
 *       button.primary(type="submit") Log in
 * ```
 */
export const login = file(
  [
    { kind: "Doctype", span: SPAN },
    el("html", {
      attrs: [attr("lang", "en")],
      children: [
        el("head", {
          children: [
            el("meta", { attrs: [attr("charset", "utf-8")] }),
            el("meta", {
              attrs: [attr("name", "viewport"), attr("content", "width=device-width, initial-scale=1")],
            }),
            el("title", { children: [{ ...text("Log in · Admin"), source: "inline" }] }),
            el("link", { attrs: [attr("rel", "stylesheet"), attr("href", "/admin.css")] }),
          ],
        }),
        el("body", {
          classes: ["login"],
          children: [
            el("form", {
              classes: ["panel"],
              attrs: [attr("method", "post"), attr("action", "/login")],
              children: [
                el("h1", { children: [{ ...text("Log in"), source: "inline" }] }),
                {
                  kind: "If",
                  branches: [
                    {
                      test: code("error"),
                      children: [
                        el("p", {
                          classes: ["error"],
                          attrs: [attr("role", "alert")],
                          children: [{ ...text(code("error")), source: "inline" }],
                        }),
                      ],
                      span: SPAN,
                    },
                  ],
                  span: SPAN,
                },
                el("label", {
                  children: [
                    text("Email"),
                    el("input", {
                      attrs: [
                        attr("name", "email"),
                        attr("type", "email"),
                        attr("autocomplete", "username"),
                        attr("required"),
                        attr("autofocus"),
                      ],
                    }),
                  ],
                }),
                el("label", {
                  children: [
                    text("Password"),
                    el("input", {
                      attrs: [
                        attr("name", "password"),
                        attr("type", "password"),
                        attr("autocomplete", "current-password"),
                        attr("required"),
                      ],
                    }),
                  ],
                }),
                el("button", {
                  classes: ["primary"],
                  attrs: [attr("type", "submit")],
                  children: [{ ...text("Log in"), source: "inline" }],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  ],
  { props: props(prop("error", "string | null")) },
);

/** The exact HTML Login.whip must render, checked by hand against the brief's rules. */
export function loginHtml(errorHtml: string): string {
  return (
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>Log in · Admin</title><link rel="stylesheet" href="/admin.css"></head>` +
    `<body class="login"><form class="panel" method="post" action="/login"><h1>Log in</h1>` +
    errorHtml +
    `<label>Email<input name="email" type="email" autocomplete="username" required autofocus></label>` +
    `<label>Password<input name="password" type="password" autocomplete="current-password" required></label>` +
    `<button class="primary" type="submit">Log in</button></form></body></html>`
  );
}
