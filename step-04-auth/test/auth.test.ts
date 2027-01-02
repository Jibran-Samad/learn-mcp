import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchClientMetadata } from "../src/auth/client-metadata.ts";
import { companiesIn } from "../src/auth/companies.ts";
import {
	authorizeAddress,
	Browser,
	CLAUDE,
	nextAddress,
	ORIGIN,
	PASSWORD,
	readClaims,
	redeemCode,
	refresh,
	send,
} from "./browser.ts";

const companies = companiesIn(env.AUTH_DB);

async function userId(email: string): Promise<string> {
	const id = await env.AUTH_DB.prepare('SELECT id FROM "user" WHERE email = ?1')
		.bind(email)
		.first<string>("id");
	return id ?? "";
}

async function addToNewCompany(person: string, name: string): Promise<string> {
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	await env.AUTH_DB.batch([
		env.AUTH_DB.prepare(
			"INSERT INTO organization (id, name, slug, createdAt) VALUES (?1, ?2, ?1, ?3)",
		).bind(id, name, now),
		env.AUTH_DB.prepare(
			"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, 'member', ?4)",
		).bind(crypto.randomUUID(), id, person, now),
	]);
	return id;
}

// The tests never reach the internet: Claude's document comes from here.
beforeEach(() => {
	vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(CLAUDE));
});
afterEach(() => {
	vi.restoreAllMocks();
});

describe("discovery", () => {
	it("says which server signs people in for /mcp", async () => {
		const response = await send("/.well-known/oauth-protected-resource/mcp");
		expect(await response.json()).toMatchObject({
			resource: `${ORIGIN}/mcp`,
			authorization_servers: [`${ORIGIN}/api/auth`],
			scopes_supported: expect.arrayContaining(["notes"]),
		});
	});

	it("offers both ways for an app to identify itself", async () => {
		const response = await send("/.well-known/oauth-authorization-server/api/auth");
		const metadata = await response.json();
		expect(metadata).toMatchObject({
			issuer: `${ORIGIN}/api/auth`,
			client_id_metadata_document_supported: true,
			registration_endpoint: `${ORIGIN}/api/auth/oauth2/register`,
			code_challenge_methods_supported: ["S256"],
			grant_types_supported: ["authorization_code", "refresh_token"],
			// Claude needs "none" and ChatGPT's document says "private_key_jwt".
			token_endpoint_auth_methods_supported: expect.arrayContaining(["none", "private_key_jwt"]),
		});
	});

	it("publishes only the public half of the signing key", async () => {
		const body = await (await send("/api/auth/jwks")).json<{ keys: Array<object> }>();
		expect(body.keys).toHaveLength(1);
		expect(body.keys[0]).not.toHaveProperty("d");
	});
});

describe("companies", () => {
	it("gives a new user one personal company, as its admin", async () => {
		const ana = new Browser("ana");
		expect((await ana.signUp()).status).toBe(200);
		expect((await ana.signIn()).status).toBe(200);

		const mine = await companies.listFor(await userId(ana.email));
		expect(mine).toHaveLength(1);
		expect(mine[0]).toMatchObject({ name: "Personal company", role: "admin" });
	});

	it("makes one company when two first sign-ins happen together", async () => {
		const now = new Date().toISOString();
		await env.AUTH_DB.prepare(
			'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?1, ?1, ?1, 0, ?2, ?2)',
		)
			.bind("twice", now)
			.run();
		await Promise.all([companies.ensureOne("twice"), companies.ensureOne("twice")]);
		expect(await companies.listFor("twice")).toHaveLength(1);
	});

	it("doesn't let a user create, or be invited to, a company", async () => {
		const ben = new Browser("ben");
		await ben.signUp();
		const create = await ben.post("/organization/create", { name: "Mine", slug: "mine" });
		expect(create.status).toBe(403);
		const invite = await ben.post("/organization/invite-member", {
			email: "cat@example.com",
			role: "admin",
		});
		expect(invite.status).toBe(404);
	});
});

describe("connecting an app", () => {
	it("signs up, asks for approval and gives a token for this server and company", async () => {
		const dan = new Browser("dan");
		const signInPage = (await dan.get(await authorizeAddress())).headers.get("Location") ?? "";
		expect(new URL(signInPage, ORIGIN).pathname).toBe("/sign-in");

		const consentPage = await nextAddress(await dan.signUp(signInPage));
		expect(new URL(consentPage, ORIGIN).pathname).toBe("/consent");
		const html = await (await dan.get(consentPage)).text();
		expect(html).toContain("claude.ai");
		expect(html).toContain("Personal company");
		expect(html).toContain(dan.email);

		const done = await nextAddress(
			await dan.post("/oauth2/consent", { accept: true }, consentPage),
		);
		expect(done).toMatch(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?/);

		const tokens = await redeemCode(done);
		const person = await userId(dan.email);
		const [company] = await companies.listFor(person);
		const claims = readClaims(tokens.access_token);
		expect(claims).toMatchObject({ sub: person, org_id: company?.id, iss: `${ORIGIN}/api/auth` });
		expect([claims.aud].flat()).toEqual([`${ORIGIN}/mcp`]);

		expect((await refresh(tokens.refresh_token)).status).toBe(200);
	});

	it("gives no code when the user cancels", async () => {
		const eve = new Browser("eve");
		const signInPage = (await eve.get(await authorizeAddress())).headers.get("Location") ?? "";
		const consentPage = await nextAddress(await eve.signUp(signInPage));
		const done = await nextAddress(
			await eve.post("/oauth2/consent", { accept: false }, consentPage),
		);
		expect(new URL(done).searchParams.get("error")).toBe("access_denied");
		expect(new URL(done).searchParams.has("code")).toBe(false);
	});

	it("asks which company, puts it in the token, and stops when the person is removed", async () => {
		const fay = new Browser("fay");
		await fay.signUp();
		const person = await userId(fay.email);
		const karachi = await addToNewCompany(person, "Karachi <b>Foods</b>");
		const outsider = await addToNewCompany(await userId("ana@example.com"), "Not Fay's");

		const signInPage = (await fay.get(await authorizeAddress())).headers.get("Location") ?? "";
		// Already signed in, so the first stop is the company page.
		expect(new URL(signInPage, ORIGIN).pathname).toBe("/select-company");
		const html = await (await fay.get(signInPage)).text();
		expect(html).toContain("Karachi &lt;b&gt;Foods&lt;/b&gt;");

		const refused = await fay.post("/organization/set-active", { organizationId: outsider });
		expect(refused.status).toBe(403);
		await fay.post("/organization/set-active", { organizationId: karachi });
		const consentPage = await nextAddress(
			await fay.post("/oauth2/continue", { postLogin: true }, signInPage),
		);
		const done = await nextAddress(
			await fay.post("/oauth2/consent", { accept: true }, consentPage),
		);
		const tokens = await redeemCode(done);
		expect(readClaims(tokens.access_token)).toMatchObject({ org_id: karachi });

		await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = ?1 AND organizationId = ?2")
			.bind(person, karachi)
			.run();
		const after = await refresh(tokens.refresh_token);
		expect(after.status).toBe(400);
		expect(await after.json()).toMatchObject({ error: "invalid_grant" });
	});

	it("refuses a request that was changed after it was signed", async () => {
		const gil = new Browser("gil");
		const signInPage = (await gil.get(await authorizeAddress())).headers.get("Location") ?? "";
		const consentPage = await nextAddress(await gil.signUp(signInPage));
		const changed = consentPage.replace("made-up-state", "another-state");
		expect((await gil.get(changed)).status).toBe(400);
	});
});

describe("signing in", () => {
	it("limits password guesses", async () => {
		const hal = new Browser("hal");
		await hal.signUp();
		const statuses: Array<number> = [];
		for (let guess = 0; guess < 5; guess += 1) {
			const response = await hal.post("/sign-in/email", {
				email: hal.email,
				password: `${PASSWORD}-wrong`,
			});
			statuses.push(response.status);
		}
		expect(statuses[0]).toBe(401);
		expect(statuses.at(-1)).toBe(429);
	});
});

describe("fetching an app's document", () => {
	const address = CLAUDE.client_id;

	it.each([301, 302, 303, 307, 308])("refuses a %i redirect", async (status) => {
		vi.mocked(fetch).mockResolvedValue(
			new Response(null, { status, headers: { Location: "https://claude.ai/other" } }),
		);
		await expect(fetchClientMetadata(address)).rejects.toThrow("redirects");
	});

	it("lets 304 Not Modified through", async () => {
		vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 304 }));
		expect((await fetchClientMetadata(address)).status).toBe(304);
	});

	it.each([
		"https://example.com/client.json",
		"http://claude.ai/client.json",
		"https://claude.ai:8443/client.json",
		"https://claude.ai.example.com/client.json",
		"https://127.0.0.1/client.json",
	])("never fetches %s", async (other) => {
		await expect(fetchClientMetadata(other)).rejects.toThrow("not on the list");
		expect(fetch).not.toHaveBeenCalled();
	});
});
