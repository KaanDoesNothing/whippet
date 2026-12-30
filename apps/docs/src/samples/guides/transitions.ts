import { defineTransition } from "whippet-lang/client";

// Keyframes from hidden to shown: entering plays them forwards, leaving backwards.
export const swing = defineTransition({
  keyframes: [
    { transform: "rotate(-6deg) scale(0.9)", opacity: 0 },
    { transform: "none", opacity: 1 },
  ],
  duration: 250,
  easing: "ease-out",
});
