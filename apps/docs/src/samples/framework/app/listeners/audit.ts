// app/listeners/audit.ts
import { defineListener } from "whippet-lang/events";
import { userRegistered } from "../events";

// Queued: `emit` stores a job, and a worker runs the handler, with retries.
export default defineListener(
  userRegistered,
  ({ userId }, { event }) => {
    console.log(`${event}: user ${String(userId)}`);
  },
  { queued: true, retries: 5 },
);
