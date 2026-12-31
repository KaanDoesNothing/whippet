import { renderEmail } from "whippet-lang/email";
import Welcome from "./app/emails/Welcome.whip";

const { html, text, subject } = await renderEmail(Welcome, { name: "Ada", link: "https://acme.test/c/1" });
// subject: "Welcome, Ada". html: the document with styles inlined.
// text: "Welcome, Ada!\n\nConfirm your address to finish signing up:\n\nConfirm my address (https://acme.test/c/1)"
console.log(subject, html.length, text);
