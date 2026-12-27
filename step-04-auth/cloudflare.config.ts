import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		// Each step deploys as its own Worker, so earlier steps stay live while graded.
		name: "learn-mcp-step-04",
		// The day this step was created, in UTC. No nodejs_compat flag: Node.js
		// compatibility is on by default for dates from 2026-08-04.
		compatibilityDate: "2026-12-27",
		entrypoint,
		env: {
			// Workers KV namespace learn-mcp-step-04-notes. The ID is not a secret.
			NOTES: bindings.kv({ id: "f6c3638af5eb47ffbd033966b54e71fc" }),
			// D1 database learn-mcp-step-04-auth: users, companies, sessions and sign-ins only.
			// The ID is not a secret.
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-04-auth",
				id: "180b011c-7743-4948-8710-275e90b3aa64",
			}),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
});
