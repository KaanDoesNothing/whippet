// app/db/factories.ts and app/db/seed.ts: fake rows for development and tests
import { defineFactory, defineSeeder } from "whippet-lang/data";
import { posts, users } from "./data-models";

export const userFactory = defineFactory(users, (fake) => ({
  email: fake.email(),
  name: fake.name(),
  bio: fake.bool(0.3) ? fake.sentence() : null,
  teamId: null,
}));

export const postFactory = defineFactory(posts, (fake) => ({
  userId: 1,
  title: fake.sentence(4),
  published: fake.bool(),
}));

// whippet db seed runs the default export of app/db/seed.ts
export default defineSeeder(async (db) => {
  const people = await userFactory.createMany(db, 10);
  for (const person of people) await postFactory.createMany(db, 3, { userId: person.id });
});
