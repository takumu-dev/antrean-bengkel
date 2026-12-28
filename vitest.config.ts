import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations("migrations"),
          // The hashes of the sample data need the same value as in scripts/serve.sh.
          PIN_SECRET: "sample-secret-for-the-local-server",
        },
      },
    })),
  ],
  test: { include: ["test/{api,rules}/**/*.test.ts"] },
});
