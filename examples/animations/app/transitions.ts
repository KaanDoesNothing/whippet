import { defineTransition } from "whippet-lang/client";

/** A custom transition: keyframes and timing, played forwards to enter and backwards to leave. */
export const swing = defineTransition({
  keyframes: [
    { transform: "rotate(-6deg) scale(0.9)", opacity: 0 },
    { transform: "none", opacity: 1 },
  ],
  duration: 250,
  easing: "ease-out",
});
