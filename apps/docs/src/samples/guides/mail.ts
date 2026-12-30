// Messages for the state and loads guide. A real app would query a database.
export interface Message {
  readonly id: number;
  readonly from: string;
  readonly subject: string;
  readonly read: boolean;
}

const messages: Message[] = [
  { id: 1, from: "Ada", subject: "Engine notes", read: false },
  { id: 2, from: "Grace", subject: "Compiler", read: true },
];

export function listMessages(folder: "inbox" | "archive", unreadOnly: boolean): Message[] {
  return messages.filter((message) => (folder === "inbox" || message.read) && (!unreadOnly || !message.read));
}

export function markRead(id: number): void {
  const index = messages.findIndex((message) => message.id === id);
  const message = messages[index];
  if (message) messages[index] = { ...message, read: true };
}
