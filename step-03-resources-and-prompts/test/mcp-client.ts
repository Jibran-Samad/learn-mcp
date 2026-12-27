import { exports } from "cloudflare:workers";
import { z } from "zod";

// MCP 2026-07-28 is stateless: there is no initialize handshake and no
// session header. Instead every request carries its own envelope: the protocol
// version and client details in params._meta, and Mcp-Method / Mcp-Name
// headers that must match the body.
const PROTOCOL_VERSION = "2026-07-28";

const envelope = {
	"io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
	"io.modelcontextprotocol/clientInfo": { name: "step-03-tests", version: "1.0.0" },
	"io.modelcontextprotocol/clientCapabilities": {},
};

// The response comes from outside the test, so we parse it with Zod instead of
// trusting a type cast: a wrong shape fails with a clear message.
const jsonRpcResponseSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.number(),
	result: z.json().optional(),
	error: z.object({ code: z.number(), message: z.string() }).optional(),
});

const toolResultSchema = z.object({
	content: z.array(z.object({ type: z.string(), text: z.string() })),
	structuredContent: z.record(z.string(), z.json()).optional(),
	isError: z.boolean().optional(),
});

const toolListSchema = z.object({
	tools: z.array(
		z.object({
			name: z.string(),
			title: z.string().optional(),
			outputSchema: z.record(z.string(), z.json()).optional(),
			annotations: z.record(z.string(), z.json()).optional(),
		}),
	),
});

export type ToolResult = z.infer<typeof toolResultSchema>;

type CallParams = { name: string; arguments: Record<string, z.core.util.JSONType> };

/** Sends one JSON-RPC request to /mcp through the Worker's own fetch handler. */
async function mcpRequest(method: string, params: CallParams | null, id: number) {
	const headers = new Headers({
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": PROTOCOL_VERSION,
		"Mcp-Method": method,
	});
	if (params !== null) {
		headers.set("Mcp-Name", params.name);
	}

	const response = await exports.default.fetch("http://example.com/mcp", {
		method: "POST",
		headers,
		body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: envelope } }),
	});
	const body = jsonRpcResponseSchema.parse(await response.json());
	if (body.error) {
		throw new Error(`${method} failed: ${body.error.message}`);
	}
	return body.result;
}

/** Lists the server's tools as a client sees them. */
export async function listTools(): Promise<z.infer<typeof toolListSchema>["tools"]> {
	const result = toolListSchema.parse(await mcpRequest("tools/list", null, 1));
	return result.tools;
}

/** Calls one tool and returns its parsed result. */
export async function callTool(
	name: string,
	args: Record<string, z.core.util.JSONType>,
	id = 1,
): Promise<ToolResult> {
	return toolResultSchema.parse(await mcpRequest("tools/call", { name, arguments: args }, id));
}
