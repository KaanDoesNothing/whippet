import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  pages: "app/pages",
  public: "public",
  http: {
    compress: true, // Brotli, zstd or gzip for text responses of 1 KB or more (the default)
    publicCacheControl: "public, max-age=3600", // public/ files; the default "no-cache" revalidates every time
  },
});
