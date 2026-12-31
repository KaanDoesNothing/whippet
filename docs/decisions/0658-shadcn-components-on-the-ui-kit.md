# 0658: Tabs, Accordion, DropdownMenu, Popover, Tooltip, Combobox, Command and DataTable on the UI kit

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

These need browser code. The UI kit has it, accessible and tested (0520 to 0529), so the port wraps the kit's
components with shadcn/ui's names and lets `kit.css` (0653) give them the theme:

| Port                     | Kit                      | Props renamed to shadcn/ui's                              |
| ------------------------ | ------------------------ | --------------------------------------------------------- |
| Tabs, TabsContent        | Tabs, TabPanel           | `defaultValue`, `orientation`; `TabsContent(tabs, value)` |
| Accordion, AccordionItem | Accordion, AccordionItem | `type="single" \| "multiple"`; `value` is the item id     |
| DropdownMenu             | DropdownMenu             | none                                                      |
| Popover                  | Popover                  | none                                                      |
| Tooltip                  | Tooltip                  | `content`                                                 |
| Combobox                 | Combobox                 | none                                                      |
| CommandDialog            | CommandPalette           | none                                                      |
| DataTable                | DataTable                | none                                                      |

shadcn/ui composes these from parts (`TabsList`, `TabsTrigger`, `DropdownMenuItem`, ...). Here items come from
props, as in the kit, because content passed into a component with browser code runs in that component's scope
(0521). Each wrapper adds a root with the caller's `class` where the kit has none. Nothing is added to the runtime:
a page loads the kit's browser code only for the components it renders (0613).
