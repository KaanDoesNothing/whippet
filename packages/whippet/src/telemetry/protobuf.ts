/**
 * A small protobuf wire-format writer and reader for exactly the OTLP messages Whippet sends (decision 0760). The
 * writer walks the OTLP/JSON object the JSON exporter already builds (`otlp.ts`) with a field table per message,
 * so both encodings share one mapping from spans, metrics and log records. Fields are written in field-number
 * order and proto3 defaults (0, "", false, empty lists) are left out, as the reference encoders do; oneof members
 * and `optional` fields are written whenever they are present.
 */

/**
 * How one field is written. `hex` is a `bytes` field the JSON mapping carries as a hex string (trace and span
 * ids); 64-bit integers arrive as decimal strings, as the JSON mapping writes them.
 *
 * @example
 * ```ts
 * const kind: WireKind = "fixed64";
 * ```
 */
export type WireKind =
  "string" | "hex" | "bool" | "uint32" | "enum" | "int64" | "fixed32" | "fixed64" | "sfixed64" | "double" | "message";

/**
 * One field of a message: its number, how it is written, and for `message` fields the nested message.
 *
 * @example
 * ```ts
 * const field: ProtoField = { name: "name", number: 5, kind: "string" };
 * ```
 */
export interface ProtoField {
  /** The field's lowerCamelCase name in the OTLP/JSON object. */
  readonly name: string;
  readonly number: number;
  readonly kind: WireKind;
  /** The nested message of a `message` field; a function so messages can refer to each other. */
  readonly message?: () => ProtoMessage;
  readonly repeated?: boolean;
  /** Repeated numbers written as one length-delimited run (proto3's default for scalars). */
  readonly packed?: boolean;
  /** A oneof member or `optional` field: written even when it holds the default value. */
  readonly presence?: boolean;
}

/**
 * A message: its fields in field-number order.
 *
 * @example
 * ```ts
 * const status: ProtoMessage = [{ name: "message", number: 2, kind: "string" }, { name: "code", number: 3, kind: "enum" }];
 * ```
 */
export type ProtoMessage = readonly ProtoField[];

/** Wire types of the protobuf encoding. */
const VARINT = 0;
const I64 = 1;
const LEN = 2;
const I32 = 5;

const WIRE_TYPES: Record<WireKind, number> = {
  string: LEN,
  hex: LEN,
  bool: VARINT,
  uint32: VARINT,
  enum: VARINT,
  int64: VARINT,
  fixed32: I32,
  fixed64: I64,
  sfixed64: I64,
  double: I64,
  message: LEN,
};

const utf8 = new TextEncoder();

/** A growing byte buffer. */
class Writer {
  bytes: Uint8Array<ArrayBuffer> = new Uint8Array(256);
  length = 0;
  private readonly view8 = new DataView(new ArrayBuffer(8));

  private room(more: number): void {
    if (this.length + more <= this.bytes.length) return;
    let size = this.bytes.length * 2;
    while (size < this.length + more) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
  }

  byte(value: number): void {
    this.room(1);
    this.bytes[this.length++] = value;
  }

  raw(data: Uint8Array): void {
    this.room(data.length);
    this.bytes.set(data, this.length);
    this.length += data.length;
  }

  varint(value: number): void {
    // Numbers up to 2^53 stay exact; larger ones (64-bit fields) go through `bigVarint`.
    let rest = value;
    while (rest >= 0x80) {
      this.byte((rest % 0x80) | 0x80);
      rest = Math.floor(rest / 0x80);
    }
    this.byte(rest);
  }

  bigVarint(value: bigint): void {
    let rest = BigInt.asUintN(64, value);
    while (rest >= 0x80n) {
      this.byte(Number(rest & 0x7fn) | 0x80);
      rest >>= 7n;
    }
    this.byte(Number(rest));
  }

  tag(number: number, wire: number): void {
    this.varint(number * 8 + wire);
  }

  fixed32(value: number): void {
    this.view8.setUint32(0, value >>> 0, true);
    this.raw(new Uint8Array(this.view8.buffer, 0, 4));
  }

  fixed64(value: bigint): void {
    this.view8.setBigUint64(0, BigInt.asUintN(64, value), true);
    this.raw(new Uint8Array(this.view8.buffer, 0, 8));
  }

  double(value: number): void {
    this.view8.setFloat64(0, value, true);
    this.raw(new Uint8Array(this.view8.buffer, 0, 8));
  }

  done(): Uint8Array<ArrayBuffer> {
    return this.bytes.slice(0, this.length);
  }
}

/** A 64-bit integer from the JSON mapping's decimal string (or a plain number). */
const big = (value: unknown): bigint => BigInt(typeof value === "number" ? Math.trunc(value) : String(value));

/**
 * Hex text as bytes; for trace and span ids.
 *
 * @example
 * ```ts
 * hexBytes("00f067aa0ba902b7").length; // 8
 * ```
 */
export function hexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length >> 1);
  for (let index = 0; index < out.length; index++)
    out[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return out;
}

/** Whether a scalar holds proto3's default value, which is left out unless the field has presence. */
function isDefault(kind: WireKind, value: unknown): boolean {
  switch (kind) {
    case "string":
    case "hex":
      return value === "";
    case "bool":
      return value === false;
    case "message":
      return false;
    default:
      return typeof value === "number" ? value === 0 : big(value) === 0n;
  }
}

function writeScalar(writer: Writer, kind: WireKind, value: unknown): void {
  switch (kind) {
    case "string":
      writer.raw(lengthPrefixed(utf8.encode(String(value))));
      return;
    case "hex":
      writer.raw(lengthPrefixed(hexBytes(String(value))));
      return;
    case "bool":
      writer.byte(value === true ? 1 : 0);
      return;
    case "uint32":
    case "enum":
      writer.varint(Number(value));
      return;
    case "int64":
      writer.bigVarint(big(value));
      return;
    case "fixed32":
      writer.fixed32(Number(value));
      return;
    case "fixed64":
    case "sfixed64":
      writer.fixed64(big(value));
      return;
    case "double":
      writer.double(Number(value));
      return;
    case "message":
      throw new TypeError("A message field is written by writeMessage.");
  }
}

function lengthPrefixed(data: Uint8Array): Uint8Array {
  const writer = new Writer();
  writer.varint(data.length);
  writer.raw(data);
  return writer.done();
}

function writeField(writer: Writer, field: ProtoField, value: unknown): void {
  if (field.kind === "message") {
    const nested = field.message?.() ?? [];
    writer.tag(field.number, LEN);
    writer.raw(lengthPrefixed(encodeMessage(nested, value)));
    return;
  }
  writer.tag(field.number, WIRE_TYPES[field.kind]);
  writeScalar(writer, field.kind, value);
}

/**
 * Encodes an OTLP/JSON-shaped object as protobuf with a message's field table. Fields the table does not list are
 * ignored; `undefined` and `null` fields are left out.
 *
 * @example
 * ```ts
 * const body = encodeMessage(TRACES_REQUEST, encodeSpans(spans, resource));
 * ```
 */
export function encodeMessage(message: ProtoMessage, value: unknown): Uint8Array<ArrayBuffer> {
  const writer = new Writer();
  if (typeof value !== "object" || value === null) return writer.done();
  for (const field of message) {
    const fieldValue: unknown = Reflect.get(value, field.name);
    if (fieldValue === undefined || fieldValue === null) continue;
    if (field.repeated === true) {
      if (!Array.isArray(fieldValue) || fieldValue.length === 0) continue;
      if (field.packed === true) {
        const run = new Writer();
        for (const item of fieldValue) writeScalar(run, field.kind, item);
        writer.tag(field.number, LEN);
        writer.raw(lengthPrefixed(run.done()));
      } else {
        for (const item of fieldValue) writeField(writer, field, item);
      }
      continue;
    }
    if (field.presence !== true && isDefault(field.kind, fieldValue)) continue;
    writeField(writer, field, fieldValue);
  }
  return writer.done();
}

/**
 * One field as read from the wire: a varint or fixed number as a `bigint`, a length-delimited field as bytes.
 *
 * @example
 * ```ts
 * const fields: WireField[] = readFields(body);
 * ```
 */
export interface WireField {
  readonly number: number;
  readonly wire: number;
  readonly value: bigint | Uint8Array;
}

/**
 * Reads the fields of one message, without a schema. Throws on a truncated or malformed message.
 *
 * @example
 * ```ts
 * readFields(new Uint8Array([0x08, 0x02])); // [{ number: 1, wire: 0, value: 2n }]
 * ```
 */
export function readFields(bytes: Uint8Array): WireField[] {
  const out: WireField[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const varint = (): bigint => {
    let result = 0n;
    for (let shift = 0n; ; shift += 7n) {
      if (at >= bytes.length || shift > 63n) throw new RangeError("Malformed protobuf varint.");
      const byte = bytes[at++] ?? 0;
      result |= BigInt(byte & 0x7f) << shift;
      if (byte < 0x80) return result;
    }
  };
  const take = (size: number): number => {
    if (at + size > bytes.length) throw new RangeError("Truncated protobuf message.");
    const start = at;
    at += size;
    return start;
  };
  while (at < bytes.length) {
    const key = varint();
    const number = Number(key >> 3n);
    const wire = Number(key & 7n);
    if (wire === VARINT) out.push({ number, wire, value: varint() });
    else if (wire === I64) out.push({ number, wire, value: view.getBigUint64(take(8), true) });
    else if (wire === I32) out.push({ number, wire, value: BigInt(view.getUint32(take(4), true)) });
    else if (wire === LEN) {
      const size = Number(varint());
      const start = take(size);
      out.push({ number, wire, value: bytes.subarray(start, start + size) });
    } else throw new RangeError(`Unsupported protobuf wire type ${String(wire)}.`);
  }
  return out;
}

/**
 * The partial success of an `Export*ServiceResponse` in protobuf: field 1 holds the rejected count (field 1) and an
 * error message (field 2) for every signal. `null` when the collector accepted everything or the body is not one.
 *
 * @example
 * ```ts
 * partialSuccess(body); // { rejected: 2, message: "too old" }
 * ```
 */
export function partialSuccess(body: Uint8Array): { readonly rejected: number; readonly message: string } | null {
  try {
    const outer = readFields(body).find((field) => field.number === 1 && field.value instanceof Uint8Array);
    if (outer === undefined || !(outer.value instanceof Uint8Array)) return null;
    let rejected = 0;
    let message = "";
    for (const field of readFields(outer.value)) {
      if (field.number === 1 && typeof field.value === "bigint") rejected = Number(BigInt.asIntN(64, field.value));
      if (field.number === 2 && field.value instanceof Uint8Array) message = new TextDecoder().decode(field.value);
    }
    return { rejected, message };
  } catch {
    return null;
  }
}
