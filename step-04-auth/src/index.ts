import { createMcpHandler } from "agents/mcp/server";
import { createAuth } from "./auth/auth.ts";
import { companiesIn } from "./auth/companies.ts";
import { authPage } from "./auth/pages.ts";
import { protect } from "./auth/protect.ts";
import { handlerFor } from "./handlers.ts";

// Answers a browser's OPTIONS question only. It never builds a server.
const preflight = createMcpHandler(
	() => {
		throw new Error("This handler is for OPTIONS requests only.");
	},
	{ route: "/mcp" },
);

export default {
	async fetch(request, env): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname === "/mcp" && request.method === "OPTIONS") {
			// A browser asks this before the real request, and can't send a token with it.
			return preflight.fetch(request);
		}

		// Built for this request only: see createAuth.
		const companies = companiesIn(env.AUTH_DB);
		const auth = createAuth({
			database: env.AUTH_DB,
			companies,
			baseURL: env.BETTER_AUTH_URL,
			secret: env.BETTER_AUTH_SECRET,
		});

		if (pathname === "/mcp") {
			return protect(
				request,
				{ auth, companies, baseURL: env.BETTER_AUTH_URL },
				(caller, authInfo) => handlerFor(caller).fetch(request, { authInfo }),
			);
		}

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
