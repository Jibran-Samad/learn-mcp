import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { z } from "zod";
import worker from "../src/index.ts";

export const ORIGIN = "http://localhost:5173";
export const PASSWORD = "a-made-up-password";

/** Sends one request to the Worker. */
export function send(
	path: string,
	init: RequestInit<IncomingRequestCfProperties> = {},
): Promise<Response> {
	const headers = new Headers(init.headers);
	if (!headers.has("cf-connecting-ip")) {
		headers.set("cf-connecting-ip", "192.0.2.1");
	}
	// Real requests always carry a Host header, and the MCP handler checks it.
	headers.set("Host", new URL(ORIGIN).host);
	const request = new Request<unknown, IncomingRequestCfProperties>(new URL(path, ORIGIN), {
		redirect: "manual",
		...init,
		headers,
	});
	return worker.fetch(request, env, createExecutionContext());
}

let people = 0;

/** A person with their own browser: it keeps cookies and has its own IP address. */
export class Browser {
	readonly email: string;
	readonly #ip: string;
	readonly #cookies = new Map<string, string>();

	constructor(name: string) {
		people += 1;
		this.email = `${name}@example.com`;
		this.#ip = `198.51.100.${people}`;
	}

	async #send(path: string, init: RequestInit<IncomingRequestCfProperties>): Promise<Response> {
		const headers = new Headers(init.headers);
		headers.set("cf-connecting-ip", this.#ip);
		headers.set("Origin", ORIGIN);
		headers.set(
			"Cookie",
			Array.from(this.#cookies, ([key, value]) => `${key}=${value}`).join("; "),
		);
		const response = await send(path, { ...init, headers });
		for (const cookie of response.headers.getSetCookie()) {
			const [, key = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
			this.#cookies.set(key, value);
		}
		return response;
	}

	get(path: string): Promise<Response> {
		return this.#send(path, {});
	}

	/** Does what the script on a sign-in page does: posts JSON to Better Auth. */
	post(path: string, body: object, pageAddress?: string): Promise<Response> {
		const oauth_query = pageAddress && new URL(pageAddress, ORIGIN).search.slice(1);
		return this.#send(`/api/auth${path}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(oauth_query ? { ...body, oauth_query } : body),
		});
	}

	/** Creates an account, passing along the app's request if there is one. */
	signUp(pageAddress?: string): Promise<Response> {
		return this.post(
			"/sign-up/email",
			{ name: "Test Person", email: this.email, password: PASSWORD },
			pageAddress,
		);
	}

	signIn(pageAddress?: string): Promise<Response> {
		return this.post("/sign-in/email", { email: this.email, password: PASSWORD }, pageAddress);
	}
}

/** Reads where Better Auth sends the browser next. */
export async function nextAddress(response: Response): Promise<string> {
	return z.object({ url: z.string() }).parse(await response.json()).url;
}

export const CLAUDE = {
	client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
	client_name: "Claude",
	redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
	grant_types: ["authorization_code", "refresh_token"],
	response_types: ["code"],
	token_endpoint_auth_method: "none",
};
const REDIRECT_URI = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "a-made-up-verifier-that-is-long-enough-for-pkce-1234567890";

/** Starts connecting, as Claude does, and returns the address the browser opens. */
export async function authorizeAddress(): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(VERIFIER));
	const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");
	const query = new URLSearchParams({
		response_type: "code",
		client_id: CLAUDE.client_id,
		redirect_uri: REDIRECT_URI,
		scope: "notes offline_access",
		state: "made-up-state",
		resource: `${ORIGIN}/mcp`,
		code_challenge: challenge,
		code_challenge_method: "S256",
	});
	return `/api/auth/oauth2/authorize?${query}`;
}

/** Clicks through the whole sign-up and approval, and returns the app's tokens. */
export async function connect(person: Browser) {
	const signInPage = (await person.get(await authorizeAddress())).headers.get("Location") ?? "";
	const consentPage = await nextAddress(await person.signUp(signInPage));
	return redeemCode(
		await nextAddress(await person.post("/oauth2/consent", { accept: true }, consentPage)),
	);
}

const tokensSchema = z.object({ access_token: z.string(), refresh_token: z.string() });

function tokenRequest(fields: Record<string, string>): Promise<Response> {
	return send("/api/auth/oauth2/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: CLAUDE.client_id,
			resource: `${ORIGIN}/mcp`,
			...fields,
		}),
	});
}

/** Swaps the one-time code in the final address for tokens. */
export async function redeemCode(finalAddress: string) {
	const code = new URL(finalAddress).searchParams.get("code") ?? "";
	const response = await tokenRequest({
		grant_type: "authorization_code",
		code,
		redirect_uri: REDIRECT_URI,
		code_verifier: VERIFIER,
	});
	return tokensSchema.parse(await response.json());
}

export function refresh(refreshToken: string): Promise<Response> {
	return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

const claimsSchema = z.object({
	sub: z.string(),
	iss: z.string(),
	aud: z.union([z.string(), z.array(z.string())]),
	org_id: z.string(),
	azp: z.string(),
	scope: z.string(),
});

/** Reads a token's claims without checking the signature. Only for looking inside in a test. */
export function readClaims(token: string): z.infer<typeof claimsSchema> {
	const payload = (token.split(".")[1] ?? "").replaceAll("-", "+").replaceAll("_", "/");
	return claimsSchema.parse(JSON.parse(atob(payload)));
}
