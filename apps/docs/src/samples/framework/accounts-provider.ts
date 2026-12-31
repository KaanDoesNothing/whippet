// app/sms.ts
import { defineAuthProvider } from "whippet-lang/accounts";

/** Your SMS gateway. */
declare function sendSms(phone: string, text: string): Promise<void>;

// Sign in with a code sent by text message, to the phone number kept in the user's data.
export const smsCode = defineAuthProvider({
  id: "sms",
  label: "Text me a code",
  fields: [{ name: "email", label: "Email", type: "email", autocomplete: "email" }],
  signIn: async ({ form }, tools) => {
    const email = (form.email ?? "").trim().toLowerCase();
    if (form.code !== undefined) {
      const record = await tools.consumeCode(email, form.code);
      const user = record === null ? null : await tools.findUserById(record.userId);
      return user === null ? null : { user };
    }
    tools.later(async () => {
      const user = await tools.handlers.findUser({ email });
      const phone = user?.data.phone;
      if (user === null || typeof phone !== "string") return;
      const code = String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
      await tools.storeCode(user, code, tools.lifetimes.code);
      await sendSms(phone, `Your code: ${code}`);
    });
    return { notice: "code-sent", redirect: tools.path("code", { email }) };
  },
});
