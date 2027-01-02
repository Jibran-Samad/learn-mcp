import type { D1Migration } from "cloudflare:test";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

declare global {
	namespace Cloudflare {
		interface Env {
			/** Added by vitest.config.ts. It doesn't exist in the deployed Worker. */
			TEST_MIGRATIONS: Array<D1Migration>;
		}
	}
}

await applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);
