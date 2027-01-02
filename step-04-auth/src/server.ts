import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import type { Caller } from "./auth/caller.ts";
import { registerSummarizeNotes } from "./prompts/summarize-notes.ts";
import { registerNoteResource } from "./resources/note.ts";
import { registerCreateNote } from "./tools/create-note.ts";
import { registerDeleteNote } from "./tools/delete-note.ts";
import { registerGetNote } from "./tools/get-note.ts";
import { registerListNotes } from "./tools/list-notes.ts";

export type RequestContext = {
	/** The signed-in user, their company and their current role. */
	caller: Caller;
	/** Called after a note is created or deleted, when the list of resources has changed. */
	onNotesChanged: () => void;
};

/**
 * Builds a fresh MCP server for one request.
 *
 * The handler in index.ts calls this factory on every request, so each request
 * gets its own McpServer with its own tools, resources and prompt. Nothing here may be
 * shared between requests: notes go in Workers KV (the NOTES binding), which
 * every copy of the Worker can read, never in memory (book lesson 17.4).
 */
export function createServer({ onNotesChanged }: RequestContext): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-04",
		version: "0.1.0",
	});

	// One file per tool in src/tools/. Registered on every request, on this request's server.
	registerListNotes(server, env.NOTES);
	registerGetNote(server, env.NOTES);
	registerCreateNote(server, env.NOTES, onNotesChanged);
	registerDeleteNote(server, env.NOTES, onNotesChanged);

	// The same notes again, but chosen by the app or the user instead of the model.
	registerNoteResource(server, env.NOTES);

	// Needs no KV: it only writes a request, which the model answers with the tools.
	registerSummarizeNotes(server);

	return server;
}
