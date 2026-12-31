/**
 * The chat room over a WebSocket (decision 0426): `/api/chat/socket`. A message posts to the room like the form
 * does, and every socket hears what the room publishes.
 */
import { t } from "elysia";
import { defineSocket, publish } from "whippet-lang/realtime";
import { addMessage } from "../../messages";

export default defineSocket({
  body: t.Object({ text: t.String({ minLength: 1, maxLength: 200 }) }),
  rateLimit: { messages: 20, per: "10s" },
  open: (socket) => {
    socket.subscribe("room:lobby");
  },
  message: async (_socket, data) => {
    addMessage("socket", data.text);
    await publish("room:lobby", { from: "socket" });
  },
});
