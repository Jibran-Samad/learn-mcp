import type { StatelessMcpHandler } from "agents/mcp/server";
import { createMcpHandler } from "agents/mcp/server";
import type { Caller } from "./auth/caller.ts";
import { callerOf } from "./auth/protect.ts";
import { createServer } from "./server.ts";

// How many people one copy of the Worker keeps a handler for.
const MAX_HANDLERS = 500;

const handlers = new Map<string, StatelessMcpHandler>();

/**
 * Returns the MCP handler for one person in one company.
 *
 * A handler holds open subscriptions/listen streams, and its notify sends a change
 * to all of them. With one shared handler, every company would hear when anyone
 * saves a note. With one each, the signal reaches only the owner of the notes.
 *
 * A handler holds no notes and no role, only streams. It still calls createServer
 * to build a new McpServer for every request. Losing one is harmless: the app then
 * sees a change the next time it asks for the list.
 */
export function handlerFor({ companyId, userId }: Caller): StatelessMcpHandler {
	const owner = JSON.stringify([companyId, userId]);
	const existing = handlers.get(owner);
	if (existing !== undefined) {
		return existing;
	}

	const handler: StatelessMcpHandler = createMcpHandler(
		({ authInfo }) =>
			createServer({
				caller: callerOf(authInfo),
				onNotesChanged: () => handler.notify.resourcesChanged(),
			}),
		{ route: "/mcp" },
	);

	// A Map remembers the order, so the first key is the oldest handler.
	const [oldest] = handlers.keys();
	if (handlers.size >= MAX_HANDLERS && oldest !== undefined) {
		handlers.delete(oldest);
	}
	handlers.set(owner, handler);
	return handler;
}
