// A project whose flag overrides live on disk, for `whippet flags` (decision 0548).
export default {
  secret: "a-test-secret-that-is-long-enough-0123456789",
  storage: { flags: { driver: "fs", base: ".whippet/flags" } },
  flags: { beta: {}, other: {} },
};
