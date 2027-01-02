import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { Auth } from "./auth.ts";
import { NOTES_SCOPE } from "./auth.ts";
import type { Companies } from "./companies.ts";
import { escapeHtml, page } from "./html.ts";

type PageContext = { request: Request; auth: Auth; companies: Companies };

const scopeDescriptions: Record<string, string> = {
	[NOTES_SCOPE]:
		"Read, add and delete your own customer notes in this company and, if you are an admin, see who its members are",
	offline_access: "Stay connected, so you don't have to sign in every time",
};

function signInPage(): Response {
	return page(
		"Sign in",
		`<form id="form">
<label id="name-row" hidden>Your name <input name="name" autocomplete="name" maxlength="100"></label>
<label>Email <input name="email" type="email" autocomplete="username" required></label>
<label>Password <input name="password" type="password" autocomplete="current-password" minlength="10" maxlength="128" required></label>
<button id="submit">Sign in</button>
<button id="switch" type="button">Create an account</button>
</form>`,
		`
const form = document.querySelector("#form");
let creating = false;
document.querySelector("#switch").addEventListener("click", (event) => {
	creating = !creating;
	document.querySelector("h1").textContent = creating ? "Create an account" : "Sign in";
	document.querySelector("#submit").textContent = creating ? "Create account" : "Sign in";
	event.target.textContent = creating ? "I already have an account" : "Create an account";
	document.querySelector("#name-row").hidden = !creating;
	form.elements.name.required = creating;
	form.elements.password.autocomplete = creating ? "new-password" : "current-password";
});
form.addEventListener("submit", (event) => {
	event.preventDefault();
	const { name, email, password } = Object.fromEntries(new FormData(form));
	if (creating) send("/sign-up/email", { name, email, password });
	else send("/sign-in/email", { email, password });
});`,
	);
}

function problemPage(message: string, status: number): Response {
	return page("This page can't be used", `<p>${escapeHtml(message)}</p>`, "", status);
}

/**
 * Reads the app's request from the page address, or returns null if it was changed
 * or is too old. Better Auth signs it, so nobody can swap in another app.
 */
async function signedRequest({ request, auth }: PageContext): Promise<URLSearchParams | null> {
	const query = new URL(request.url).searchParams;
	const { secret } = await auth.$context;
	return (await verifyOAuthQueryParams(query.toString(), secret)) ? query : null;
}

async function selectCompanyPage(context: PageContext): Promise<Response> {
	const session = await context.auth.api.getSession({ headers: context.request.headers });
	if (session === null) {
		return problemPage("Go back to your AI app and connect again to sign in.", 401);
	}
	const mine = await context.companies.listFor(session.user.id);
	const buttons = mine.map(
		({ id, name, role }) =>
			`<button class="company" data-id="${escapeHtml(id)}">${escapeHtml(name)} (${escapeHtml(role)})</button>`,
	);
	return page(
		"Choose a company",
		`<p>The app will work with this company only. To use another one later, connect again.</p>
${buttons.join("\n")}`,
		`
for (const button of document.querySelectorAll(".company")) {
	button.addEventListener("click", () =>
		send("/organization/set-active", { organizationId: button.dataset.id }, () =>
			send("/oauth2/continue", { postLogin: true })));
}`,
	);
}

/** The host of an address, or the whole address for one without a host. */
function hostOf(address: string): string {
	return URL.parse(address)?.host || address;
}

async function consentPage(context: PageContext): Promise<Response> {
	const { request, auth, companies } = context;
	const query = await signedRequest(context);
	const clientId = query?.get("client_id");
	const redirectUri = query?.get("redirect_uri");
	if (!query || !clientId || !redirectUri) {
		return problemPage("This link has expired. Go back to your AI app and connect again.", 400);
	}
	const session = await auth.api.getSession({ headers: request.headers });
	if (session === null) {
		return problemPage("Go back to your AI app and connect again to sign in.", 401);
	}

	const [client, mine] = await Promise.all([
		auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: request.headers }),
		companies.listFor(session.user.id),
	]);
	const company = mine.find(({ id }) => id === session.session.activeOrganizationId);
	const scopes = (query.get("scope") ?? "").split(" ").filter((scope) => scope !== "");

	// The app chose its own name, so the page also shows two things it can't fake:
	// where its document lives and where the answer will be sent.
	const identity = clientId.startsWith("https://")
		? hostOf(clientId)
		: "Not confirmed: this app registered itself";

	return page(
		"Connect this app?",
		`<dl>
<dt>The app says it is</dt><dd>${escapeHtml(client.client_name ?? "an app without a name")}</dd>
<dt>Its identity comes from</dt><dd>${escapeHtml(identity)}</dd>
<dt>You will be sent back to</dt><dd>${escapeHtml(hostOf(redirectUri))}</dd>
<dt>You are signed in as</dt><dd>${escapeHtml(session.user.email)}</dd>
<dt>Company</dt><dd>${escapeHtml(company?.name ?? "None")}</dd>
<dt>The app will be able to</dt>
${scopes.map((scope) => `<dd>${escapeHtml(scopeDescriptions[scope] ?? scope)}</dd>`).join("\n")}
</dl>
<p>Allow this only if you started connecting this app yourself.</p>
<button id="allow">Allow</button>
<button id="cancel">Cancel</button>`,
		`
document.querySelector("#allow").addEventListener("click", () => send("/oauth2/consent", { accept: true }));
document.querySelector("#cancel").addEventListener("click", () => send("/oauth2/consent", { accept: false }));`,
	);
}

/** Serves the three sign-in pages, or returns null for any other address. */
export async function authPage(context: PageContext): Promise<Response | null> {
	if (context.request.method !== "GET") {
		return null;
	}
	switch (new URL(context.request.url).pathname) {
		case "/sign-in":
			return signInPage();
		case "/select-company":
			return selectCompanyPage(context);
		case "/consent":
			return consentPage(context);
		default:
			return null;
	}
}
