import type { DatabaseSync } from "node:sqlite";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { APIError, betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { fetchClientMetadata, isAllowedMetadataUrl } from "./client-metadata.ts";
import type { Companies } from "./companies.ts";

/** The one permission an app can ask for today. Step 16 splits it into smaller ones. */
export const NOTES_SCOPE = "notes";

/** The claim in the access token that holds the company the user chose. */
export const COMPANY_CLAIM = "org_id";

export type AuthSettings = {
	/** D1 in the Worker. SQLite in memory only while generating the schema. */
	database: D1Database | DatabaseSync;
	companies: Companies;
	/** The server's public address, without a path. */
	baseURL: string;
	secret: string;
};

/** The address of the MCP endpoint. Every access token is made for this address only. */
export function mcpResource(baseURL: string): string {
	return new URL("/mcp", baseURL).href;
}

/**
 * Builds the sign-in server. Call it once per request: on Workers, a database
 * connection made in one request can't be used by the next one.
 */
export function createAuth({ database, companies, baseURL, secret }: AuthSettings) {
	return betterAuth({
		appName: "Stockroom Notes",
		baseURL,
		secret,
		database,

		// Sign-up is open and no email is sent, so an address here is not verified.
		emailAndPassword: { enabled: true, minPasswordLength: 10 },

		disabledPaths: [
			// Gives out a session token signed with the same key as access tokens.
			"/token",
			// An invitation is matched by email. While emails are unverified, a stranger
			// could sign up with an invited person's address and join the company.
			"/organization/invite-member",
			"/organization/accept-invitation",
		],

		// Slows down password guessing. Counted in D1, because a Worker's memory is
		// not shared between its copies.
		rateLimit: { enabled: true, storage: "database" },
		advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },

		databaseHooks: {
			session: {
				create: {
					// Runs at every sign-in. The first one creates the personal company.
					async before(session) {
						const mine = await companies.ensureOne(session.userId);
						// With several companies, leave it empty so the user is asked.
						const activeOrganizationId = mine.length === 1 ? mine[0]?.id : null;
						return { data: { ...session, activeOrganizationId } };
					},
				},
			},
		},

		plugins: [
			// Signs the access tokens, and publishes the public key that checks them.
			jwt({ disableSettingJwtHeader: true }),

			// Companies, members and roles.
			organization({ allowUserToCreateOrganization: false, creatorRole: "admin" }),

			// The OAuth server, set up for MCP.
			mcp({
				resource: mcpResource(baseURL),
				loginPage: "/sign-in",
				consentPage: "/consent",
				scopes: [NOTES_SCOPE, "offline_access"],
				// People only. No tokens for a program with nobody behind it.
				grantTypes: ["authorization_code", "refresh_token"],
				accessTokenExpiresIn: 10 * 60,
				// A refresh token works once. Using an old one again ends that connection.
				refreshTokenReuseInterval: 0,
				resourceSeedScope: "process",

				postLogin: {
					page: "/select-company",
					async shouldRedirect({ user, session, isContinuation }) {
						const mine = await companies.listFor(user.id);
						const chosen = mine.some(({ id }) => id === session.activeOrganizationId);
						return !chosen || (!isContinuation && mine.length > 1);
					},
					// Stored with the approval, so the connection keeps this company.
					async consentReferenceId({ user, session }) {
						const companyId = session.activeOrganizationId;
						if (
							typeof companyId !== "string" ||
							(await companies.roleOf(user.id, companyId)) === null
						) {
							throw new APIError("FORBIDDEN", { message: "Choose one of your companies first." });
						}
						return companyId;
					},
				},

				// Runs for every new token, refreshes included, so a person who was removed
				// from the company gets no more tokens for it.
				async customAccessTokenClaims({ user, referenceId }) {
					if (!user || !referenceId || (await companies.roleOf(user.id, referenceId)) === null) {
						throw new APIError("BAD_REQUEST", {
							error: "invalid_grant",
							error_description: "This person is no longer a member of the company.",
						});
					}
					return { [COMPANY_CLAIM]: referenceId };
				},

				// Dynamic Client Registration: the fallback for apps without a metadata
				// document. Anyone can register an app this way, but it gets nothing until
				// a user signs in and approves it.
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				clientRegistrationDefaultScopes: [NOTES_SCOPE, "offline_access"],
				clientRegistrationDefaultApplicationType: "infer",
			}),

			// Client ID Metadata Documents: the preferred way, used by Claude and ChatGPT.
			cimd({
				metadataProfile: "mcp-2026-07-28",
				fetchClientMetadataResource: fetchClientMetadata,
				isMetadataDocumentUrlAllowed: isAllowedMetadataUrl,
			}),
		],
	});
}

export type Auth = ReturnType<typeof createAuth>;
