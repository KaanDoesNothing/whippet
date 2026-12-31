# 0657: Checkbox, Switch, RadioGroup, Progress, Slider and Select on native controls

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

shadcn/ui draws these with Radix as `button`s with ARIA roles. The port uses the platform's controls in the theme:

- **Checkbox and RadioGroupItem:** `input` with `appearance-none` and shadcn/ui's classes; the check mark (a Lucide
  path) or the dot is a sibling shown with `peer-checked:`. **Switch** is a checkbox with `role="switch"` and a thumb
  sibling moved with `peer-checked:translate-x-*` (mirrored in right to left).
- **Progress** is `<progress>`, styled through `::-webkit-progress-*` and `::-moz-progress-bar`, because shadcn/ui's
  indicator is moved with a `style` attribute, which a strict `style-src` refuses.
- **Slider** is `<input type="range">` with styled thumbs.
- **Select** is a native `<select>` (shadcn/ui ships the same as NativeSelect), with SelectItem as `option` and
  SelectGroup as `optgroup`, and a chevron drawn over it.

They submit with their form, work without a script, and keep the platform's keyboard and screen reader behaviour on
every device, which is what the forms of 0450 need. Limits (0669): one slider thumb, no filled track, the open
select list is the browser's, no indeterminate checkbox.
