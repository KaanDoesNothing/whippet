/**
 * `whippet-lang/data` (decisions 0550 to 0559): models described with `t` schemas, a typed query builder kept thin
 * over SQL, SQLite and Postgres behind one asynchronous interface, migrations generated from the models, factories
 * and seeders, and model events published to the real-time hub. It builds on `whippet-lang/db`: the same
 * migrations folder, runner and `whippet db` command.
 *
 * @example
 * ```ts
 * import { t } from "elysia";
 * import { defineData, defineModel } from "whippet-lang/data";
 * import { defineDatabase } from "whippet-lang/db";
 *
 * export const users = defineModel("users", { columns: { id: t.Integer(), email: t.String({ format: "email" }) } });
 * const db = defineData({ database: defineDatabase({ path: "data/app.sqlite" }), models: { users } });
 * const ada = await db.users.where({ email: "ada@example.com" }).first();
 * ```
 */
export { belongsTo, defineModel, hasMany, hasOne } from "./model";
export type {
  AnyModel,
  Columns,
  IndexDefinition,
  InsertOf,
  Model,
  ModelDefinition,
  OnDelete,
  Relation,
  RelationKind,
  RowOf,
} from "./model";
export type { Column, ColumnKind } from "./columns";
export { defineData, isData } from "./data";
export type { AllOptions, Data, DataCalls, DataOptions, ModelMap, Query, Table } from "./data";
export type { PoolOptions } from "./pool";
export type { QueryProblem } from "./scope";
export type { Operators, OrderBy, Page, Where } from "./query";
export { ident, sql } from "./sql";
export type { Dialect, Fragment } from "./sql";
export { modelTopic } from "./events";
export type { ModelChange, ModelEvent, ModelListener } from "./events";
export { createFake } from "./fake";
export type { Fake } from "./fake";
export { defineFactory, defineSeeder } from "./factory";
export type { Factory, FactoryOptions, FactoryTarget, Seeder } from "./factory";
export { createTablesSql, migrationText, snapshotOf } from "./schema";
export { defineBlueprints } from "../blueprints/define";
export type { BlueprintAction, BlueprintOptions, Blueprints, BlueprintsOptions } from "../blueprints/define";
export type { Snapshot } from "./schema";
