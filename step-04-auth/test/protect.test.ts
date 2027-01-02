import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createAuth } from "../src/auth/auth.ts";
import { identifyCaller } from "../src/auth/caller.ts";
import { companiesIn } from "../src/auth/companies.ts";
import { Browser, connect, ORIGIN, readClaims, send } from "./browser.ts";

const companies = companiesIn(env.AUTH_DB);

function callMcp(token?: string): Promise<Response> {
	return send("/mcp", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": "2026-07-28",
			"Mcp-Method": "tools/list",
			...(token === undefined ? null : { Authorization: `Bearer ${token}` }),
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/list",
			params: {
				_meta: {
					"io.modelcontextprotocol/protocolVersion": "2026-07-28",
					"io.modelcontextprotocol/clientInfo": { name: "protect-tests", version: "1.0.0" },
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
}

/** Signs a token with the server's real key, so that only the changed claims are wrong. */
async function sign(claims: object): Promise<string> {
	const auth = createAuth({
		database: env.AUTH_DB,
		companies,
		baseURL: env.BETTER_AUTH_URL,
		secret: env.BETTER_AUTH_SECRET,
	});
	const { token } = await auth.api.signJWT({ body: { payload: { ...claims } } });
	return token;
}

describe("/mcp without a valid token", () => {
	it("answers 401 and says where to sign in", async () => {
		const response = await callMcp();
		expect(response.status).toBe(401);
		const challenge = response.headers.get("WWW-Authenticate");
		expect(challenge).toContain(
			`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
		);
		expect(challenge).toContain('scope="notes"');
	});

	it("refuses a made-up token", async () => {
		expect((await callMcp("not-a-token")).status).toBe(401);
	});

	it("refuses a token whose company was changed", async () => {
		const { access_token } = await connect(new Browser("ida"));
		const [header, , signature] = access_token.split(".");
		const claims = { ...readClaims(access_token), org_id: "another-company" };
		const payload = btoa(JSON.stringify(claims))
			.replaceAll("+", "-")
			.replaceAll("/", "_")
			.replaceAll("=", "");
		expect((await callMcp(`${header}.${payload}.${signature}`)).status).toBe(401);
	});

	it("checks the address, the maker, the expiry and the permission", async () => {
		const { access_token } = await connect(new Browser("jan"));
		const now = Math.floor(Date.now() / 1000);
		const good = { ...readClaims(access_token), iat: now, exp: now + 60 };

		// Proves that the changes below are the only reason for a refusal.
		expect((await callMcp(await sign(good))).status).toBe(200);

		const otherServer = await sign({ ...good, aud: "https://example.com/mcp" });
		expect((await callMcp(otherServer)).status).toBe(401);
		const otherMaker = await sign({ ...good, iss: "https://example.com/api/auth" });
		expect((await callMcp(otherMaker)).status).toBe(401);
		const expired = await sign({ ...good, iat: now - 1200, exp: now - 600 });
		expect((await callMcp(expired)).status).toBe(401);

		const noPermission = await callMcp(await sign({ ...good, scope: "offline_access" }));
		expect(noPermission.status).toBe(403);
		expect(noPermission.headers.get("WWW-Authenticate")).toContain("insufficient_scope");
	});
});

describe("/mcp with a valid token", () => {
	it("knows the user, the company and the role, and notices changes at once", async () => {
		const { access_token } = await connect(new Browser("kim"));
		const claims = readClaims(access_token);
		expect((await callMcp(access_token)).status).toBe(200);
		expect(await identifyCaller(claims, companies)).toEqual({
			userId: claims.sub,
			companyId: claims.org_id,
			role: "admin",
		});

		// The token stays the same. Only the database changes.
		await env.AUTH_DB.prepare("UPDATE member SET role = 'member' WHERE userId = ?1")
			.bind(claims.sub)
			.run();
		expect(await identifyCaller(claims, companies)).toMatchObject({ role: "member" });

		await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = ?1").bind(claims.sub).run();
		const removed = await callMcp(access_token);
		expect(removed.status).toBe(403);
		expect(await removed.text()).toContain("no longer a member");
	});

	it("lets a browser ask its question first, without a token", async () => {
		const response = await send("/mcp", {
			method: "OPTIONS",
			headers: { Origin: "http://localhost:6274", "Access-Control-Request-Method": "POST" },
		});
		expect(response.ok).toBe(true);
		expect(response.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
	});
});
