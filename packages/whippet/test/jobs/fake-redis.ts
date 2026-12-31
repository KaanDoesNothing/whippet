/**
 * A Redis double with the commands the jobs backend sends (strings, sorted sets, sets), replying as Bun's
 * `RedisClient` does: strings, numbers, arrays and `null`.
 */
import type { RedisLike } from "../../src/storage/redis";

export function fakeRedis(): RedisLike & { readonly commands: string[] } {
  const strings = new Map<string, string>();
  const zsets = new Map<string, Map<string, number>>();
  const sets = new Map<string, Set<string>>();
  const commands: string[] = [];
  const zset = (key: string): Map<string, number> => {
    let found = zsets.get(key);
    if (found === undefined) {
      found = new Map();
      zsets.set(key, found);
    }
    return found;
  };
  const sorted = (key: string): string[] =>
    [...zset(key).entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([member]) => member);
  const bound = (text: string): number => (text === "-inf" ? -Infinity : text === "+inf" ? Infinity : Number(text));
  const run = (command: string, args: string[]): unknown => {
    const [key = "", ...rest] = args;
    switch (command) {
      case "GET":
        return strings.get(key) ?? null;
      case "SET":
        if (rest.includes("NX") && strings.has(key)) return null;
        strings.set(key, rest[0] ?? "");
        return "OK";
      case "DEL":
        return strings.delete(key) ? 1 : 0;
      case "ZADD":
        zset(key).set(rest[1] ?? "", Number(rest[0]));
        return 1;
      case "ZREM":
        return zset(key).delete(rest[0] ?? "") ? 1 : 0;
      case "ZCARD":
        return zset(key).size;
      case "ZRANGE": {
        const members = rest.includes("REV") ? sorted(key).reverse() : sorted(key);
        const stop = Number(rest[1]);
        return members.slice(Number(rest[0]), stop < 0 ? members.length + stop + 1 : stop + 1);
      }
      case "ZRANGEBYSCORE": {
        const low = bound(rest[0] ?? "");
        const high = bound(rest[1] ?? "");
        const found = sorted(key).filter((member) => {
          const score = zset(key).get(member) ?? 0;
          return score >= low && score <= high;
        });
        const limit = rest.indexOf("LIMIT");
        return limit < 0
          ? found
          : found.slice(Number(rest[limit + 1]), Number(rest[limit + 1]) + Number(rest[limit + 2]));
      }
      case "SADD": {
        const set = sets.get(key) ?? new Set();
        set.add(rest[0] ?? "");
        sets.set(key, set);
        return 1;
      }
      case "SMEMBERS":
        return [...(sets.get(key) ?? [])];
      default:
        throw new Error(`fake redis: ${command} is not supported`);
    }
  };
  return {
    commands,
    send(command, args) {
      commands.push(command);
      return Promise.resolve(run(command, args));
    },
  };
}
