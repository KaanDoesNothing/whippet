# 0676: Calendar, DatePicker, Carousel and Chart

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md); ports items of
[0669](0669-shadcn-port-gaps.md).

- **Calendar** follows the WAI-ARIA date picker grid: arrows by day and week, Home and End within the week, Page Up
  and Down by month (Shift: year), Enter or Space to choose; one day is in the tab order. Days are ISO strings in
  UTC, so the server and the browser agree whatever their time zones. The grid is 42 fixed buttons whose day comes
  from client state (`days`), so no client-rendered block is needed; the first render's days come from `calendar.ts`
  on the server, and the browser code repeats the arithmetic (browser code may call only whippet-lang/client and
  /format, 0511). Month, weekday and full-date names come from whippet-lang/format in the page's locale or `locale`.
  `value`, `min` and `max`; `value` is bindable. Not ported: ranges and several months at once.
- **DatePicker** is a button and a Calendar in the browser's `popover`; choosing a day closes it and gives focus back.
  It uses `bind:value` and `on:valuechange` on its own Calendar call.
- **Carousel** is CSS scroll snapping with previous and next buttons (disabled at the ends from the `scroll` event)
  and arrow keys; no script library (shadcn/ui uses Embla), no automatic rotation (WAI-ARIA carousel pattern).
- **Chart** is SVG the server draws from `chart.ts` (bands, round ticks, bars, lines, areas) in `--chart-1` to
  `--chart-5`, with a legend and the numbers in a table (visible with `showTable`). shadcn/ui wraps Recharts; a
  browser chart library would be a dependency and ship script for a picture. No tooltips: the table has the numbers.
