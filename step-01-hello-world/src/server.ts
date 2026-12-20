import { McpServer } from "@modelcontextprotocol/server";
import { registerGetTime } from "./tools/get-time.ts";
import { registerGreet } from "./tools/greet.ts";

/**
 * Builds a fresh MCP server for one request.
 *
 * The handler in index.ts calls this factory on every request, so each request
 * gets its own McpServer with its own registered tools. Nothing here may be
 * shared between requests: anything that must last goes in a store, never in
 * memory (book lesson 17.4).
 */
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "0.1.0",
	});

	// One file per tool in src/tools/. Registered on every request, on this request's server.
	registerGreet(server);
	registerGetTime(server);

	return server;
}
