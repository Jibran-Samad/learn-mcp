import { requireMcpAuth } from "@better-auth/mcp";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Auth } from "./auth.ts";
import { mcpResource, NOTES_SCOPE } from "./auth.ts";
import type { Caller } from "./caller.ts";
import { callerSchema, identifyCaller } from "./caller.ts";
import type { Companies } from "./companies.ts";

type Protection = { auth: Auth; companies: Companies; baseURL: string };

const tokenSchema = z.object({ azp: z.string(), scope: z.string(), exp: z.number() });

function notAMember(): Response {
	// A plain 403. Asking the user to sign in again would not help: only an admin of
	// the company can let them back in.
	return Response.json(
		{
			jsonrpc: "2.0",
			error: { code: -32_000, message: "You are no longer a member of this company." },
			id: null,
		},
		{ status: 403 },
	);
}

/**
 * Lets a request through to `serve` only with a valid access token.
 *
 * Better Auth checks the signature, that our sign-in server made the token, that it
 * is meant for this server's /mcp address, that it has not expired, and that the
 * user approved the notes permission. Otherwise it answers 401 (or 403 for a missing
 * permission) with a WWW-Authenticate header that says where to sign in.
 */
export function protect(
	request: Request,
	{ auth, companies, baseURL }: Protection,
	serve: (caller: Caller, authInfo: AuthInfo) => Promise<Response>,
): Promise<Response> {
	const resource = mcpResource(baseURL);
	const check = requireMcpAuth(
		auth,
		async (_request, claims) => {
			const caller = await identifyCaller(claims, companies);
			if (caller === null) {
				return notAMember();
			}
			const { azp, scope, exp } = tokenSchema.parse(claims);
			return serve(caller, {
				// The tools never need the token itself, so it stops here.
				token: "",
				clientId: azp,
				scopes: scope.split(" "),
				expiresAt: exp,
				resource: new URL(resource),
				extra: { caller },
			});
		},
		{ resource, requiredScopes: [NOTES_SCOPE] },
	);
	return check(request);
}

/** Reads the caller that protect() passed on. Throws if a request got past it. */
export function callerOf(authInfo: AuthInfo | undefined): Caller {
	return callerSchema.parse(authInfo?.extra?.["caller"]);
}
