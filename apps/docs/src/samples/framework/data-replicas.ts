// app/db.ts in production: a pool per server, reads spread over two replicas
import { defineData } from "whippet-lang/data";
import { posts, teams, users } from "./data-models";

export default defineData({
  url: Bun.env.DATABASE_URL ?? "postgres://app@db-primary/app",
  replicas: [
    Bun.env.DATABASE_REPLICA_1_URL ?? "postgres://app@db-replica-1/app",
    Bun.env.DATABASE_REPLICA_2_URL ?? "postgres://app@db-replica-2/app",
  ],
  // Skip a replica that trails the primary by more than two seconds
  replicaLag: "2s",
  // Per server and per worker: 4 workers x 10 = 40 connections to each server
  pool: { max: 10, idleTimeout: "1m", maxAge: "30m", timeout: "10s" },
  models: { teams, users, posts },
});
