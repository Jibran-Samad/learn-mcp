import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { registerCreateNote } from "./tools/create-note.ts";
import { registerDeleteNote } from "./tools/delete-note.ts";
import { registerGetNote } from "./tools/get-note.ts";
import { registerListNotes } from "./tools/list-notes.ts";

/**
 * Builds a fresh MCP server for one request.
 *
 * The handler in index.ts calls this factory on every request, so each request
 * gets its own McpServer with its own registered tools. Nothing here may be
 * shared between requests: notes go in Workers KV (the NOTES binding), which
 * every copy of the Worker can read, never in memory (book lesson 17.4).
 */
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-02",
		version: "0.1.0",
	});

	// One file per tool in src/tools/. Registered on every request, on this request's server.
	registerListNotes(server, env.NOTES);
	registerGetNote(server, env.NOTES);
	registerCreateNote(server, env.NOTES);
	registerDeleteNote(server, env.NOTES);

	return server;
}
