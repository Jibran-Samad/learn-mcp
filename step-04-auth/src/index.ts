import type { StatelessMcpHandler } from "agents/mcp/server";
import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

// Created once, when the Worker starts. The handler holds no request data:
// it calls the createServer factory to build a new McpServer for every request.
// Pass a factory, never a server built once and shared.
//
// The per-request server is gone once its response is sent, so it can't tell other
// clients that the list of notes changed. The handler can: it holds the open
// subscriptions/listen streams, so the tools announce changes through it.
const handler: StatelessMcpHandler = createMcpHandler(
	() => createServer({ onNotesChanged: () => handler.notify.resourcesChanged() }),
	{ route: "/mcp" },
);

export default {
	fetch(request, env, ctx): Promise<Response> {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
