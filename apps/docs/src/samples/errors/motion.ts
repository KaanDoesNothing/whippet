import { defineTransition } from "whippet-lang/client";

// A custom transition for `transition:use`: data made with defineTransition.
export const swing = defineTransition({ keyframes: [{ transform: "rotate(-6deg)", opacity: 0 }, {}] });

// The same keyframes as a plain object, which `transition:use` refuses (WHIP5006).
export const plain = { keyframes: [{ transform: "rotate(-6deg)", opacity: 0 }, {}] };
