/** Messages sent through the contact form. In memory: a real site would mail them or keep them in its database. */
export interface Message {
  readonly name: string;
  readonly email: string;
  readonly message: string;
}

const inbox: Message[] = [];

/** Keeps a message from the contact form. */
export function receive(message: Message): void {
  inbox.push(message);
}

/** Every message received, oldest first; the tests read it. */
export function received(): readonly Message[] {
  return inbox;
}
