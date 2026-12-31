// The types of ctx.config and publicConfig() for this app (decision 0415).
declare module "whippet-lang" {
  interface RuntimeConfig {
    greeting: string;
  }
  interface PublicRuntimeConfig {
    siteName: string;
  }
}

export {};
