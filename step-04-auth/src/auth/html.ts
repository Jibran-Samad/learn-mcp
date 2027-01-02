// Small helpers for the sign-in pages. The pages are plain HTML with one short
// script each, so there is no framework to load before someone types a password.

const ENTITIES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};

/** Makes text safe to put in a page. App and company names come from strangers. */
export function escapeHtml(text: string): string {
	return text.replaceAll(/[&<>"']/g, (character) => ENTITIES[character] ?? character);
}

const STYLE = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; line-height: 1.5; }
body { max-width: 26rem; margin: 10vh auto; padding: 0 1.25rem; }
h1 { font-size: 1.4rem; }
label { display: block; margin: 1rem 0; }
[hidden] { display: none; }
input { display: block; box-sizing: border-box; width: 100%; padding: .6rem; font: inherit; }
button { padding: .6rem 1rem; font: inherit; cursor: pointer; margin: .25rem .5rem .25rem 0; }
.company { display: block; width: 100%; text-align: left; }
.problem { color: #c5221f; min-height: 1.5rem; }
dt { font-weight: 600; margin-top: .75rem; } dd { margin: 0; overflow-wrap: anywhere; }
`;

// Shared by every page. send() calls Better Auth, passing along the signed request
// that the app started with, and then goes where Better Auth says.
const SHARED_SCRIPT = `
const problem = document.querySelector(".problem");
const oauth_query = location.search.slice(1);
async function send(path, body, next) {
	problem.textContent = "";
	const buttons = document.querySelectorAll("button");
	for (const button of buttons) button.disabled = true;
	try {
		const response = await fetch("/api/auth" + path, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(oauth_query === "" ? body : { ...body, oauth_query }),
		});
		const result = await response.json().catch(() => null);
		if (!response.ok) {
			throw new Error(result?.message ?? result?.error_description ?? "Something went wrong. Try again.");
		}
		if (next) return await next();
		if (result?.url) location.assign(result.url);
		else document.querySelector("main").textContent = "Done. You can close this page and go back to your AI app.";
	} catch (error) {
		problem.textContent = error.message;
	} finally {
		for (const button of buttons) button.disabled = false;
	}
}
`;

/** Builds a complete page. `body` is HTML, so escape every value you put in it. */
export function page(title: string, body: string, script = "", status = 200): Response {
	// Only a script that carries this one-time value runs, so text that slips into
	// the page can never run as code.
	const nonce = crypto.randomUUID();
	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} - Stockroom Notes</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
${body}
<p class="problem" role="alert"></p>
</main>
${script === "" ? "" : `<script type="module" nonce="${nonce}">${SHARED_SCRIPT}${script}</script>`}
</body>
</html>`;

	return new Response(html, {
		status,
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			"Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
			// The address holds the signed request, so don't store it or pass it on.
			"Cache-Control": "no-store",
			"Referrer-Policy": "no-referrer",
			"X-Content-Type-Options": "nosniff",
		},
	});
}
