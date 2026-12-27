import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		// Each step deploys as its own Worker, so earlier steps stay live while graded.
		name: "learn-mcp-step-03",
		// The day this step was created, in UTC. No nodejs_compat flag: Node.js
		// compatibility is on by default for dates from 2026-08-04.
		compatibilityDate: "2026-12-27",
		entrypoint,
		env: {
			// Workers KV namespace learn-mcp-step-03-notes. The ID is not a secret.
			NOTES: bindings.kv({ id: "f85bd7c587654ba1b5e9b6dfd09c5363" }),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
});
