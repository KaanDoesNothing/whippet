# 0890: Tracker performance: cn, variants and class attributes remember their answers

**Status:** accepted, 2027-01-01. Follows the numbers of [0870](0870-dogfooding-findings.md) ("not profiled
further") with the method of [0810](0810-performance-pass.md). No syntax change, no new dependency, no change to the
HTML of any page.

## Method

- The tracker was built (`whippet build`), seeded (`whippet db seed`, 40 issues) and started (`whippet start`, one
  worker on Windows). `whippet bench` sent the load with the seeded owner's session cookie, without
  `Accept-Encoding`, as in 0870.
- Profiles: `bun --cpu-prof --cpu-prof-interval=200` on the built server under 15 s of load, summed by function.
  Bun's profiler charges time the process spends waiting to the frame that ran last: an idle server showed 98% of
  its samples in the jobs worker's `nap`. Large native entries under the jobs worker, `setTimeout`, Elysia's
  `sucrose` and the root were read as idle and left out.
- Queries: `bun:sqlite`'s `Database.prototype.query` wrapped in a scratch script, counting and timing each
  statement over 300 requests at one connection.
- Numbers are A/B, back to back, same machine (AMD Ryzen 7 5800, Windows 11, Bun 1.5.0, other agents using it): a
  script copies one variant's files over the tree, runs `whippet build`, starts the server, runs `whippet bench`,
  stops it, then does the same for the other variant, in alternating rounds. Medians of the rounds.
- HTML: eleven pages (the issue list with and without filters, in English and German, an issue, the dashboard,
  the team, the inbox, the new issue form, the start page, `/api/issues`) fetched from a build of `origin/main` and
  of this branch, with the signed snapshot and listen tokens blanked: byte-identical.

## Hot spots found

On `origin/main`, the issue list `/projects/WEB` took about 5.8 ms of CPU per request; at 20 connections that is
the p50 of about 110 ms of 0870. The ~100 ms was queueing, not one slow step.

1. **`cn()` was 41% of the samples**, almost all of it `groupOf`, which tries up to 150 regular expressions per
   class to find its Tailwind group. `badgeVariants({ variant: "outline" })` merges about 30 classes and the issue
   list called it for every label of every issue; `buttonVariants`, `inputVariants`, the dropdown menu and the
   command menu of the layout call `cn()` on every page. The issue list's render was 28.5% of the samples, the
   labels dialog 6.7%, the account menu's `MenuPanel` 4.2%, all mostly `cn()`.
2. **`classAttr` was 7% of the samples once `cn()` was fast**: `class={buttonVariants()}` hands it 300 characters
   that it split into a `Set` and joined again on every render.
3. **SQLite, about 0.68 ms a request, 21 statements**, is now the largest item (about a fifth of the CPU).
   `projects` by id runs 3 times (the issue list's guard and load, the labels dialog's guard), `people` by id 3 times
   (authors, assignees, members) and `labels` of the project twice (filters, labels dialog). A live component runs its
   guard and loads again on every refresh, so it reads what the page already read; that is by design.
   On this machine a `bun:sqlite` read of one 7-column row costs about 14 µs outside a transaction, 8 µs inside one,
   and 7 µs in memory, against 0.3 µs for one integer column: most of it is turning the TEXT values into strings, the
   rest the implicit transaction's locks. That is Bun's and SQLite's, not Whippet's.
4. Everything else is at most 2% each: snapshot JSON and signing (`json`, `sign`, 1.5% each), the session
   (`openSession`, 1.3%, one statement), the account (`findUserById`, 0.5%, one statement), policy checks (under 1%),
   Markdown of an issue (`renderMarkdown`, 1.1% of the rotation), i18n (`formatParts`, `localizePath`, under 0.5%),
   compression (`compressResponse`, 1.1% with `br`). The inbox badge's count is one indexed statement of about 19 µs.

## Changes (all in Whippet)

1. **`cn()` remembers each class list** (`ui/cn.ts`): the joined tokens decide the answer, so the answer is kept by
   them, and the group of each class base is kept too. Both maps hold 1,024 entries and drop their oldest when full,
   since classes can come from data.
2. **`variants()` remembers each selection** (`ui/variants.ts`): the value chosen for every variant and every name a
   compound variant tests, plus the caller's `class` and `className` when they are text, keyed as JSON. 256 per
   function, oldest dropped. A selection whose `class` is an array or object is merged each time.
   `badgeVariants({ variant: "outline" })` went from 758 to 201 ns, `buttonVariants()` from 872 to 217 ns.
3. **`classAttr` remembers each attribute** (`server/attributes.ts`): every part is split at white space, so the
   parts joined by line breaks give the same names in the same order and decide the answer. 2,048 entries, oldest
   dropped. A test compares it with the old function on 5,000 generated lists twice, past the limit, including lists
   that differ only in where a line break falls. The client block helpers share the function and grew by 83 bytes
   gzipped (3,684 to 3,767).

The docs say so: [cn and variants](/shadcn/cn) ("Answers are remembered", and that a config should not be changed
after `variants()`), and the performance guide has "Finding what is slow" (profiling a built app, reading idle time,
why a live component repeats the page's queries).

## Results

`/projects/WEB`, closed loop, 20 connections, 8 s after 1 s of warm-up, five rounds each:

| Variant       | Requests/s |      p50 |      p99 |
| ------------- | ---------: | -------: | -------: |
| `origin/main` |      169.9 | 113.1 ms | 201.5 ms |
| this branch   |      462.9 |  41.4 ms |  69.3 ms |
| change        |      ×2.72 |     -63% |     -66% |

The steps, each A/B'd on its own (three rounds): `cn()` alone took the list from 164.4 to 389.9 requests per second
(p50 116.9 to 49.1 ms); `classAttr` on top of it from 418.8 to 452.3 (p50 46.1 to 42.8 ms).

Open loop (`--rate 150/s`, at most 50 in flight, three rounds): p50 6.03 to 2.53 ms, p99 17.67 to 4.41 ms. The
branch holds 400 requests per second at p50 2.63 ms, p99 13.35 ms; `origin/main` cannot send that many.

The rotation of 0870 (`/`, `/issues/WEB-1`, `/api/issues`, 20 connections, three rounds): 436.9 to 836.6 requests
per second, p50 45.0 to 23.5 ms, p99 84.1 to 43.4 ms.

`bun bench/run.ts --check` passes; none of its entries call `cn()`.

## What the tracker did wrong, and what did not help

- **Nothing in the tracker was the cause.** Calling `badgeVariants()` per label is what shadcn/ui code does; a fast
  `cn()` is the framework's job. Hoisting the call to a constant would have helped only this template.
- **Sharing rows between the page and its live components** (a per-request memo of `projectById`, or passing the
  project as a prop) would save about 5 of the 21 statements, some 0.15 ms of 2.1 ms. Not done: an action that
  writes and then runs the loads again in the same request would read the memo's old rows, and a project from props
  would let the guard check the snapshot's copy instead of the current row, which is the point of running it again.
- **One query for `with("author", "assignee")`**, both `people`, would save one statement of about 30 µs. Left for a
  change to the query layer with its own tests.
- **Clearing instead of dropping the oldest** in `cn()`'s maps was not measured apart; dropping the oldest keeps the
  component classes, which are asked for most, when data fills the map.
