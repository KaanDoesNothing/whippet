/**
 * Reads a Server-Sent Events body (decision 0423) as the HTML standard describes it: lines split on CR, LF or
 * CRLF, `field: value` pairs, a blank line ends an event, lines starting with `:` are comments. Only `id`,
 * `event` and `data` are kept; `retry` is ignored because the push script schedules its own reconnects.
 */

/**
 * One event of the stream.
 *
 * @example
 * ```ts
 * const event: StreamEvent = { id: "Xq0v-3", type: "refresh", data: '{"r":[0]}' };
 * ```
 */
export interface StreamEvent {
  readonly id: string | null;
  readonly type: string;
  readonly data: string;
}

/**
 * Turns chunks of text into events. Returns a function to feed with each chunk; it calls `onEvent` for every
 * complete event.
 *
 * @example
 * ```ts
 * const feed = eventParser((event) => console.log(event.type));
 * feed("event: open\ndata: {}\n\n");
 * ```
 */
export function eventParser(onEvent: (event: StreamEvent) => void): (chunk: string) => void {
  let buffer = "";
  let id: string | null = null;
  let type = "";
  let data: string[] = [];
  const line = (text: string): void => {
    if (text === "") {
      if (data.length > 0) onEvent({ id, type: type === "" ? "message" : type, data: data.join("\n") });
      type = "";
      data = [];
      return;
    }
    if (text.startsWith(":")) return;
    const colon = text.indexOf(":");
    const field = colon === -1 ? text : text.slice(0, colon);
    let value = colon === -1 ? "" : text.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") data.push(value);
    else if (field === "event") type = value;
    else if (field === "id" && !value.includes("\0")) id = value;
  };
  return (chunk) => {
    buffer += chunk;
    // A CR at the very end may be half of a CRLF; it waits for the next chunk.
    const end = buffer.endsWith("\r") ? buffer.length - 1 : buffer.length;
    const parts = buffer.slice(0, end).split(/\r\n|\r|\n/);
    buffer = (parts.pop() ?? "") + buffer.slice(end);
    for (const part of parts) line(part);
  };
}
