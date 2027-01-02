import type { D1Migration } from "cloudflare:test";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, vi } from "vitest";
import { CLAUDE } from "./browser.ts";

declare global {
	namespace Cloudflare {
		interface Env {
			/** Added by vitest.config.ts. It doesn't exist in the deployed Worker. */
			TEST_MIGRATIONS: Array<D1Migration>;
		}
	}
}

await applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);

// The tests never reach the internet: Claude's document comes from here.
beforeEach(() => {
	vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(CLAUDE));
});
afterEach(() => {
	vi.restoreAllMocks();
});
