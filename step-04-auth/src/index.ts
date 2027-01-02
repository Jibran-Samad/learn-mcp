import type { StatelessMcpHandler } from "agents/mcp/server";
import { createMcpHandler } from "agents/mcp/server";
import { createAuth } from "./auth/auth.ts";
import { companiesIn } from "./auth/companies.ts";
import { authPage } from "./auth/pages.ts";
import { createServer } from "./server.ts";

// Created once, when the Worker starts. The handler holds no request data:
// it calls the createServer factory to build a new McpServer for every request.
// Pass a factory, never a server built once and shared.
//
// The per-request server is gone once its response is sent, so it can't tell other
// clients that the list of notes changed. The handler can: it holds the open
// subscriptions/listen streams, so the tools announce changes through it.
const handler: StatelessMcpHandler = createMcpHandler(
	() => createServer({ onNotesChanged: () => handler.notify.resourcesChanged() }),
	{ route: "/mcp" },
);

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname === "/mcp") {
			// Still open to everyone. Instruction 5 puts it behind sign-in.
			return handler(request, env, ctx);
		}

		// Built for this request only: see createAuth.
		const companies = companiesIn(env.AUTH_DB);
		const auth = createAuth({
			database: env.AUTH_DB,
			companies,
			baseURL: env.BETTER_AUTH_URL,
			secret: env.BETTER_AUTH_SECRET,
		});

		// Better Auth answers its own API and the discovery documents that tell an AI
		// app where to sign in.
		if (pathname.startsWith("/api/auth/") || pathname.startsWith("/.well-known/")) {
			return auth.handler(request);
		}
		return (
			(await authPage({ request, auth, companies })) ?? new Response("Not found", { status: 404 })
		);
	},
} satisfies ExportedHandler<Cloudflare.Env>;
