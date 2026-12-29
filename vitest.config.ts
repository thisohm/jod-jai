import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      // เทสต์ใช้ AI จำลอง ไม่ต่อ Workers AI จริงจึงไม่ต้องล็อกอินและไม่กินโควตา
      remoteBindings: false,
      miniflare: {
        bindings: {
          LINE_CHANNEL_SECRET: "test-secret",
          LINE_CHANNEL_ACCESS_TOKEN: "test-token",
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
        },
      },
    })),
  ],
  test: { setupFiles: ["./test/setup.ts"] },
});
