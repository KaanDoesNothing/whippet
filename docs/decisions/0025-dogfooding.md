# 0025: Dogfooding: a real app and a newcomer's first hour

**Status:** accepted, 2027-01-01. The improvement loop continues. Whippet has wide features and thousands of tests,
but nobody has built a real app with it; each example exercises a slice. Real use finds what tests of a slice miss:
friction between features, unclear errors, missing docs, slow paths.

1. **A real app, `examples/tracker`:** a multi-user issue tracker built only from the public API and the docs, as an
   app author would, using accounts, teams and roles, live components, real-time updates, Markdown comments with
   uploads, search, pagination, email notifications through jobs, a streamed dashboard, the shadcn components, i18n,
   and a production build with workers. Every bug found in Whippet is fixed with a test; every friction point (an
   unclear error, a missing helper, a docs gap) is fixed or recorded.
2. **A newcomer's first hour:** starting from an empty folder, follow the README, `create-whippet`, the getting
   started page and the tutorial exactly as written, on Windows and in a Linux container, and fix every step that
   fails, confuses or is out of date.

Each lands as its own pull request, merged when CI is green. Nothing is deployed or published.
