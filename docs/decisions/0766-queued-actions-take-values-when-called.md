# 0766: A queued action takes its bound values when it is called

**Status:** accepted, 2026-12-31. Fixes the request queue of [0170](0170-live-protocol-contract.md); found by the
real-time example's burst test ([0424](0424-push-client.md)).

## The bug

CI on `main` (665e7a4) failed `examples/realtime/test/realtime.e2e.ts`, "a burst of messages arrives complete": Ada
sent five messages in a row and Bob's page showed four. Bob's page was right: the server only ever had four. Ada's
page lost one.

A component runs its requests one after another (0170). A push refresh (0424) joins the same queue, but it is not
an action, so `pending(send)` stays false and the Send button stays enabled while it runs. The runtime read the
changed bound values when a request reached the front of the queue, not when it was called. So on Ada's page:

1. "one" is sent; the server publishes, and Ada's own stream asks her component to refresh.
2. The refresh is in flight. The test fills "two" and clicks Send: `send` is queued behind the refresh, and the
   button is now disabled.
3. The test fills "three" (filling does not wait for the button). The queued `send` has not run yet, so the
   changed `draft` is now "three".
4. `send` runs and posts "three". The click for "three" waits for the button, then sends an empty draft, which
   the action refuses with "Write a message."

A person typing fast hits the same window: press Enter, start the next message while a refresh or another request
is in flight, and the first message goes out with the second's text. Delaying the refresh requests of Ada's page by
300 ms reproduced it every time, at 665e7a4 and with the runtime of 85a214f (before the recent telemetry, data and
streaming merges): it has been there since the queue read values at run time, and CI only shows it when a refresh
answers slowly.

## Decision

- An action takes the changed bound values, and the input count that decides which typed values survive its
  answer, at the moment it is called (when the helpers release a held call, 0530, for one they hold). Values typed
  after that go with the next request, and the answer to this one keeps them in their fields, as for a request
  already in flight.
- A refresh still takes the values when it runs: it is not something the visitor asked for at a given moment, and
  what it sends is applied to the state the next action starts from.
- An action the helpers retry after the server could not be reached (`.queue`, 0536) still sends the values it was
  first sent with and takes nothing new.

The brief's rule, "server values are sent with the next action", is unchanged; the next action is now the next one
called rather than the next one to reach the server.

## Tests

`examples/todo/test/runtime.e2e.ts`, "a queued action sends the values it was called with": an action in flight for
300 ms, a second one called with "first", then "second" typed while it waits. Without the change the second request
sent "second"; now it sends "first", the field keeps "second", and the next Enter sends it. The real-time example's
test file passed 35 times in a row, 17 of them with every core busy.

The browser runtime grows by 53 bytes gzipped (10,636 to 10,689).
