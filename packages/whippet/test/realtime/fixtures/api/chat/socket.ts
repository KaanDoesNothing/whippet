import { t } from "elysia";
import { defineSocket, publish } from "../../../../../src/realtime/index";
import { Forbidden } from "../../../../../src/server/forbidden";

/** A chat room for the socket tests: `x-user: banned` may not connect, `x-user: closed` is refused by `false`. */
export default defineSocket({
  body: t.Object({ text: t.String({ minLength: 1, maxLength: 50 }) }),
  maxMessage: 256,
  rateLimit: { messages: 5, per: 60 },
  upgrade: ({ ctx }) => {
    const who = String(Reflect.get(ctx, "who") ?? "guest");
    if (who === "banned") throw new Forbidden();
    return who !== "closed";
  },
  open: (socket) => {
    socket.subscribe("chat");
    socket.send({ hello: String(Reflect.get(socket.ctx, "who") ?? "guest") });
  },
  message: async (socket, data) => {
    if (data.text === "boom") throw new Error("handler failed");
    if (data.text === "leave") {
      socket.unsubscribe("chat");
      socket.send({ left: true });
      return;
    }
    await publish("chat", { from: socket.id.length > 0 ? "someone" : "", text: data.text });
  },
});
