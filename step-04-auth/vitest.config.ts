import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [
		cloudflareTest(async () => ({
			config: true,
			miniflare: {
				// Test values only. They replace what .dev.vars and cloudflare.config.ts hold.
				bindings: {
					BETTER_AUTH_URL: "http://localhost:5173",
					BETTER_AUTH_SECRET: "a-made-up-secret-that-only-the-tests-use",
					TEST_MIGRATIONS: await readD1Migrations("./migrations"),
				},
			},
		})),
	],
	test: { setupFiles: ["./test/apply-migrations.ts"] },
});
