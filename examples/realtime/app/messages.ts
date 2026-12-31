/**
 * The chat room of the real-time example: the last messages in memory, shared by every visitor. A real app keeps
 * them in a database; the push works the same way.
 */

/** One message. */
export interface Message {
  readonly id: number;
  readonly author: string;
  readonly text: string;
}

const LIMIT = 50;
const messages: Message[] = [];
let next = 1;

/**
 * The newest messages, oldest first.
 *
 * @example
 * ```ts
 * listMessages(); // [{ id: 1, author: "Ada", text: "Hello" }]
 * ```
 */
export function listMessages(): readonly Message[] {
  return [...messages];
}

/**
 * Adds a message and returns it; only the last 50 are kept.
 *
 * @example
 * ```ts
 * addMessage("Ada", "Hello");
 * ```
 */
export function addMessage(author: string, text: string): Message {
  const message = { id: next++, author, text };
  messages.push(message);
  if (messages.length > LIMIT) messages.shift();
  return message;
}

/**
 * Empties the room (tests).
 *
 * @example
 * ```ts
 * clearMessages();
 * ```
 */
export function clearMessages(): void {
  messages.length = 0;
}
