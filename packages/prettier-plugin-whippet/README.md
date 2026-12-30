# prettier-plugin-whippet

> **This is an experiment.** Whippet was built out of curiosity to see what AI can do. Do not use it for anything
> that matters.

A [Prettier 3](https://prettier.io) plugin that prints `.whip` files in Whippet's canonical style. `whippet fmt`
uses it; you can also add it to a Prettier config:

```json
{ "plugins": ["prettier-plugin-whippet"] }
```

Files with parse errors are refused with the compiler's diagnostics instead of being rewritten.
