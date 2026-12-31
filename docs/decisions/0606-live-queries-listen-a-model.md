# 0606: Live queries are `listen db.posts`: no new line

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Item 5 of [0017](0017-full-stack-framework.md). **Syntax change,
raised as such:** the `listen` line (0420) accepts more values; no keyword is added.

```whip
@server
  guard authorize(ctx, "posts.list")
  listen db.posts
  load posts = await db.posts.where({ status: "published" }).orderBy("createdAt", "desc").all()
```

## The syntax, precisely

`listen expr` (0420) now takes a **listen target** or a list of them. A target is:

- a topic string, as before;
- a model made by `defineModel` (an object with string `name`, boolean `publish` and string `primaryKey`), which
  stands for the topic `model:<name>`;
- an object whose `model` is such a model, which is what `db.<table>` of a `defineData` object is.

The shadow TypeScript declares `$$listen(topics: $$ListenTarget | readonly $$ListenTarget[])` with that union, so
`listen 42` and `listen { name: 1 }` stay type errors. All rules of 0420 are unchanged: evaluated after the guard of
every render, from props, `ctx` and imports only (WHIP3013 for state and loads). A model with `publish: false` is a
developer error at render, naming the fix.

## Why not a `live posts = ...` line

A `live` line that both loads and subscribes would need the topic from the query. The query is an arbitrary
expression, so either the compiler guesses the table from its text (fragile), or the data layer records which tables
a load read at run time (then topics would depend on loads, which 0420 forbids because state can steer loads). It
would also be a new keyword in the parser, checker, codegen, shadow, formatter, ESLint parser and grammar, for the
same behaviour as two existing lines. Widening `listen` needs only the shadow declaration and one conversion in
`topicList`, keeps the subscription visible and separate from the query, and reads as what it does. The suggested
`listen model:posts` string already works too; the model form is typed and cannot be misspelled.
