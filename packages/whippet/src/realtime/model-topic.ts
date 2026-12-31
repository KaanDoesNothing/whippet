/**
 * Live queries (decision 0606): a `listen` line may name a model, or a table of a `defineData` object, instead of a
 * topic string. It stands for `model:<name>`, the topic the data layer publishes each committed write on (0555).
 * Recognised by shape, so the real-time code does not import the data layer.
 */

/** What `listen` accepts besides strings: a model from `defineModel`, or `db.<table>`, whose model has a name. */
interface ModelLike {
  readonly name: string;
  readonly publish: boolean;
  readonly primaryKey: string;
}

const isModelLike = (value: unknown): value is ModelLike =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "name") === "string" &&
  typeof Reflect.get(value, "publish") === "boolean" &&
  typeof Reflect.get(value, "primaryKey") === "string";

/**
 * Turns a model or a table into its topic, and leaves anything else as it is for the topic check. A model with
 * `publish: false` never publishes, so listening to it is a developer error rather than a page that never updates.
 *
 * @example
 * ```ts
 * listenTarget("Posts", db.posts); // "model:posts"
 * listenTarget("Posts", "orders"); // "orders"
 * ```
 */
export function listenTarget(component: string, value: unknown): unknown {
  const table: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "model") : undefined;
  const model = isModelLike(value) ? value : isModelLike(table) ? table : undefined;
  if (model === undefined) return value;
  if (!model.publish) {
    throw new TypeError(
      `${component}: listen ${model.name}: the model has \`publish: false\`, so its changes never reach the hub. ` +
        `Remove \`publish: false\` from defineModel("${model.name}") or listen to a topic you publish yourself.`,
    );
  }
  return `model:${model.name}`;
}
