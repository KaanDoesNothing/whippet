/**
 * Factories and seeders (decision 0556): a factory builds valid insert values for a model from fake data, and
 * inserts them into any data object that has the model, in tests and in `app/db/seed.ts`.
 */
import { createFake, type Fake } from "./fake";
import type { AnyModel, InsertOf, RowOf } from "./model";

/**
 * What factories and seeders need of a data object: the table of a model. Every `defineData` object has it.
 *
 * @example
 * ```ts
 * const target: FactoryTarget = db;
 * ```
 */
export interface FactoryTarget {
  table(model: AnyModel): {
    insert(values: object): Promise<unknown>;
    insertMany(values: readonly object[]): Promise<unknown>;
  };
}

/**
 * A factory made by {@link defineFactory}.
 *
 * @example
 * ```ts
 * const ada = await userFactory.create(db, { name: "Ada" });
 * const ten = await userFactory.createMany(db, 10);
 * ```
 */
export interface Factory<M extends AnyModel> {
  readonly model: M;
  /** Values for one row, not inserted. */
  make(overrides?: Partial<InsertOf<M>>): InsertOf<M>;
  makeMany(count: number, overrides?: Partial<InsertOf<M>>): InsertOf<M>[];
  /** Inserts one row and returns it as stored. */
  create(db: FactoryTarget, overrides?: Partial<InsertOf<M>>): Promise<RowOf<M>>;
  /** Inserts `count` rows in one statement and returns them. */
  createMany(db: FactoryTarget, count: number, overrides?: Partial<InsertOf<M>>): Promise<RowOf<M>[]>;
}

/**
 * Options of {@link defineFactory}.
 *
 * @example
 * ```ts
 * const options: FactoryOptions = { seed: 7 };
 * ```
 */
export interface FactoryOptions {
  /** The fake generator's seed. Default 1: the same rows every run. */
  readonly seed?: number;
}

/**
 * Describes how to make rows of a model. `build` gets the fake helper and the row's number (from 1) and returns
 * insert values; `overrides` given to `make` or `create` replace some of them.
 *
 * @example
 * ```ts
 * import { defineFactory } from "whippet-lang/data";
 * import { users } from "./models";
 *
 * export const userFactory = defineFactory(users, (fake) => ({
 *   email: fake.email(),
 *   name: fake.name(),
 * }));
 * ```
 */
export function defineFactory<M extends AnyModel>(
  model: M,
  build: (fake: Fake, index: number) => InsertOf<M>,
  options: FactoryOptions = {},
): Factory<M> {
  const fake = createFake(options.seed ?? 1);
  let index = 0;
  const make = (overrides: Partial<InsertOf<M>> = {}): InsertOf<M> => {
    index += 1;
    return { ...build(fake, index), ...overrides };
  };
  const makeMany = (count: number, overrides: Partial<InsertOf<M>> = {}) => {
    if (!Number.isInteger(count) || count < 0) throw new TypeError("factory.makeMany: count is a whole number.");
    return Array.from({ length: count }, () => make(overrides));
  };
  // The data object's table for this model; `table` throws when the model is not among its models.
  const tableOf = (db: FactoryTarget) => db.table(model);
  return Object.freeze({
    model,
    make,
    makeMany,
    // A table of M stores and returns M's rows; the data object's own types are wider here.
    create: async (db: FactoryTarget, overrides?: Partial<InsertOf<M>>) =>
      (await tableOf(db).insert(make(overrides))) as RowOf<M>,
    createMany: async (db: FactoryTarget, count: number, overrides?: Partial<InsertOf<M>>) =>
      (await tableOf(db).insertMany(makeMany(count, overrides))) as RowOf<M>[],
  });
}

/**
 * What `app/db/seed.ts` exports by default: a function that fills the database, run by `whippet db seed`.
 *
 * @example
 * ```ts
 * const seed: Seeder = async (db) => { await userFactory.createMany(db, 10); };
 * ```
 */
export type Seeder<D extends FactoryTarget = FactoryTarget> = (db: D) => Promise<void> | void;

/**
 * Declares the seeder; returns it unchanged.
 *
 * @example
 * ```ts
 * // app/db/seed.ts
 * import { defineSeeder } from "whippet-lang/data";
 * import { userFactory } from "./factories";
 *
 * export default defineSeeder(async (db) => {
 *   await userFactory.createMany(db, 10);
 * });
 * ```
 */
export function defineSeeder<D extends FactoryTarget = FactoryTarget>(seeder: Seeder<D>): Seeder<D> {
  return seeder;
}
