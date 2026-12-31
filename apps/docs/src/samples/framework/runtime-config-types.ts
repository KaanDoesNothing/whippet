// app/runtime-config.d.ts: the types of ctx.config and publicConfig()
declare module "whippet-lang" {
  interface RuntimeConfig {
    paymentsKey: string;
    retries: number;
  }
  interface PublicRuntimeConfig {
    apiBase: string;
  }
}

export {};
