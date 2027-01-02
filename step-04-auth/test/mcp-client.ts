import { z } from "zod";
import { Browser, connect, send } from "./browser.ts";

// MCP 2026-07-28 is stateless: there is no initialize handshake and no
// session header. Instead every request carries its own envelope: the protocol
// version and client details in params._meta, and Mcp-Method / Mcp-Name
// headers that must match the body.
const PROTOCOL_VERSION = "2026-07-28";

const envelope = {
	"io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
	"io.modelcontextprotocol/clientInfo": { name: "step-04-tests", version: "1.0.0" },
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

const resourceListSchema = z.object({
	resources: z.array(
		z.object({
			uri: z.string(),
			name: z.string(),
			title: z.string().optional(),
			mimeType: z.string().optional(),
		}),
	),
	cacheScope: z.string(),
});

const templateListSchema = z.object({
	resourceTemplates: z.array(z.object({ uriTemplate: z.string(), name: z.string() })),
});

const resourceContentsSchema = z.object({
	contents: z.array(z.object({ uri: z.string(), mimeType: z.string(), text: z.string() })),
	cacheScope: z.string(),
});

const promptListSchema = z.object({
	prompts: z.array(
		z.object({
			name: z.string(),
			title: z.string().optional(),
			arguments: z
				.array(
					z.object({
						name: z.string(),
						description: z.string().optional(),
						required: z.boolean().optional(),
					}),
				)
				.optional(),
		}),
	),
});

const promptSchema = z.object({
	messages: z.array(
		z.object({
			role: z.string(),
			content: z.object({ type: z.literal("text"), text: z.string() }),
		}),
	),
});

let signedIn: Promise<string> | undefined;

/** Signs in one test user for the whole test file. */
function accessToken(): Promise<string> {
	signedIn ??= connect(new Browser("tester")).then((tokens) => tokens.access_token);
	return signedIn;
}

type Params = Record<string, z.core.util.JSONType>;

/** A JSON-RPC error, which is how a resource read fails: there is no isError result. */
export class McpError extends Error {
	readonly code: number;

	constructor(code: number, message: string) {
		super(message);
		this.code = code;
	}
}

/**
 * Posts one JSON-RPC request to /mcp through the Worker's own fetch handler. It is
 * called directly, not over exports.default.fetch: that gives each call its own
 * request context, and in tests a stream opened by one call can't then be written
 * to by another, which is what a list-changed notification does.
 */
async function post(
	method: string,
	params: Params,
	id: number,
	{ name, token }: { name?: string; token?: string } = {},
): Promise<Response> {
	const headers = new Headers({
		"Content-Type": "application/json",
		Authorization: `Bearer ${token ?? (await accessToken())}`,
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": PROTOCOL_VERSION,
		"Mcp-Method": method,
	});
	if (name !== undefined) {
		headers.set("Mcp-Name", name);
	}

	return send("/mcp", {
		method: "POST",
		headers,
		body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: envelope } }),
	});
}

async function mcpRequest(
	method: string,
	params: Params,
	id: number,
	options?: { name?: string; token?: string },
) {
	const response = await post(method, params, id, options);
	const body = jsonRpcResponseSchema.parse(await response.json());
	if (body.error) {
		throw new McpError(body.error.code, body.error.message);
	}
	return body.result;
}

/** Options for a request, leaving out what is not set. Without a token, the test user calls. */
function as(token?: string, name?: string): { name?: string; token?: string } {
	return { ...(token === undefined ? null : { token }), ...(name === undefined ? null : { name }) };
}

/** Lists the server's tools as a client sees them. */
export async function listTools(): Promise<z.infer<typeof toolListSchema>["tools"]> {
	const result = toolListSchema.parse(await mcpRequest("tools/list", {}, 1));
	return result.tools;
}

/** Calls one tool and returns its parsed result. */
export async function callTool(
	name: string,
	args: Params,
	id = 1,
	token?: string,
): Promise<ToolResult> {
	return toolResultSchema.parse(
		await mcpRequest("tools/call", { name, arguments: args }, id, as(token, name)),
	);
}

/** Lists the resources a person could attach. */
export async function listResources(token?: string): Promise<z.infer<typeof resourceListSchema>> {
	return resourceListSchema.parse(await mcpRequest("resources/list", {}, 1, as(token)));
}

export async function listResourceTemplates(): Promise<z.infer<typeof templateListSchema>> {
	return templateListSchema.parse(await mcpRequest("resources/templates/list", {}, 1));
}

/** Reads one resource. The Mcp-Name header carries the URI for resources/read. */
export async function readResource(
	uri: string,
	token?: string,
): Promise<z.infer<typeof resourceContentsSchema>> {
	return resourceContentsSchema.parse(
		await mcpRequest("resources/read", { uri }, 1, as(token, uri)),
	);
}

/** Lists the prompts a person could pick. */
export async function listPrompts(): Promise<z.infer<typeof promptListSchema>["prompts"]> {
	return promptListSchema.parse(await mcpRequest("prompts/list", {}, 1)).prompts;
}

/** Fills in one prompt and returns its messages. */
export async function getPrompt(
	name: string,
	args: Params,
): Promise<z.infer<typeof promptSchema>["messages"]> {
	const result = await mcpRequest("prompts/get", { name, arguments: args }, 1, { name });
	return promptSchema.parse(result).messages;
}

/**
 * Opens a subscriptions/listen stream for changes to the resource list. next()
 * waits for the next message and returns its method.
 */
export async function listenForResourceChanges(token?: string) {
	const response = await post(
		"subscriptions/listen",
		{ notifications: { resourcesListChanged: true } },
		99,
		as(token),
	);
	if (response.body === null) {
		throw new Error("subscriptions/listen returned no stream");
	}
	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = "";

	return {
		async next(): Promise<string> {
			for (;;) {
				// Each server-sent event ends with a blank line.
				const end = buffer.indexOf("\n\n");
				if (end !== -1) {
					const event = buffer.slice(0, end);
					buffer = buffer.slice(end + 2);
					const data = /^data: (.+)$/m.exec(event)?.[1];
					if (data !== undefined) {
						return z.object({ method: z.string() }).parse(JSON.parse(data)).method;
					}
					continue;
				}
				const { done, value } = await reader.read();
				if (done) {
					throw new Error("the stream closed");
				}
				buffer += value;
			}
		},
		close: () => reader.cancel(),
	};
}
