import type { ApiContext } from "../../../../../src/router/api-route";

export function GET({ query }: ApiContext) {
  return { query };
}

export function POST({ body, headers }: ApiContext) {
  headers.set("x-echo", "1");
  return { body };
}

export function PUT() {
  return "text";
}

export function DELETE() {
  return undefined;
}
