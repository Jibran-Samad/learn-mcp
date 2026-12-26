import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// One Zod schema gives the TypeScript type, the runtime check and the JSON
// Schema that clients see in tools/list. trim() runs before the length checks,
// so "   " is rejected as empty rather than greeted.
const inputSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1, "name must not be empty")
		.max(100, "name must be 100 characters or fewer")
		.describe("The name of the person to greet, for example Ayesha. 1 to 100 characters."),
});

const outputSchema = z.object({
	name: z.string().describe("The trimmed name that was greeted."),
	greeting: z.string().describe("The greeting text."),
});

export function registerGreet(server: McpServer): void {
	server.registerTool(
		"greet",
		{
			title: "Greet someone",
			// Descriptions are prompts for the model: say what it does and when to use it.
			description:
				"Returns a short, friendly greeting for one person by name. Use it when the user asks you to greet or say hello to someone.",
			inputSchema,
			outputSchema,
			// Reads nothing and changes nothing, so clients can call it without asking.
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ name }) => {
			const output = { name, greeting: `Hello, ${name}! Welcome to Stockroom.` };
			return {
				// A short text summary for the model, plus the same data as structured content.
				content: [{ type: "text", text: output.greeting }],
				structuredContent: output,
			};
		},
	);
}
