import type { CimdOptions } from "@better-auth/cimd";

// Claude and ChatGPT identify themselves with a web address (their client ID) that
// holds a small document about the app. Our server fetches an address that a
// stranger sent, so it must not be tricked into fetching something private (SSRF).
//
// Better Auth asks the fetcher to resolve the host once and connect to that exact
// address. A Worker's fetch can't do that, so we allow only these known hosts.
// That is stricter, but it means a new AI app needs a reviewed change here.
const ALLOWED_HOSTS: ReadonlySet<string> = new Set(["claude.ai", "chatgpt.com"]);

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

export function isAllowedMetadataUrl(address: string): boolean {
	const url = URL.parse(address);
	return (
		url !== null &&
		url.protocol === "https:" &&
		url.port === "" &&
		url.username === "" &&
		url.password === "" &&
		ALLOWED_HOSTS.has(url.hostname)
	);
}

/** Fetches an app's metadata document, or the public keys that document points to. */
export const fetchClientMetadata: CimdOptions["fetchClientMetadataResource"] = async (
	input,
	init,
) => {
	// "manual" hands a redirect back to us instead of following it.
	const request = new Request(input, { ...init, redirect: "manual" });
	// Checked here as well as in cimd(), because the public keys come through here only.
	if (!isAllowedMetadataUrl(request.url)) {
		throw new Error("This host is not on the list of allowed AI apps.");
	}

	const response = await fetch(request);
	if (REDIRECT_STATUSES.has(response.status)) {
		await response.body?.cancel();
		throw new Error("The app's metadata address redirects, which is not allowed.");
	}
	// 304 Not Modified is not a redirect: it says that our cached copy is still good.
	return response;
};
