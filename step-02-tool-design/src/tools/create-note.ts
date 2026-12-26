import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { noteTypes, saveNote } from "../notes-store.ts";

const inputSchema = z.object({
	customer: z
		.string()
		.trim()
		.min(1, "customer must not be empty")
		.max(80, "customer must be 80 characters or fewer")
		.describe("The customer business the note is about, for example Karachi Foods."),
	type: z
		.enum(noteTypes)
		.describe(
			"How the contact happened: call (phone), visit (in person), message (email, WhatsApp or text) or other.",
		),
	text: z
		.string()
		.trim()
		.min(1, "text must not be empty")
		.max(2000, "text must be 2,000 characters or fewer")
		.describe(
			"What to remember, including people and dates, for example: Ali wants a price list on Friday.",
		),
});

export function registerCreateNote(server: McpServer, kv: KVNamespace): void {
	server.registerTool(
		"create_note",
		{
			title: "Add a customer note",
			description:
				"Adds a new customer account note and returns its ID. Use it when the user wants to add, save, write down or log a note about a customer, such as a call or a visit. It always creates a new note and cannot change an existing one.",
			inputSchema,
		},
		async (input) => {
			const note = await saveNote(kv, input);
			return {
				content: [
					{ type: "text", text: `Saved a ${note.type} note for ${note.customer}. ID: ${note.id}` },
				],
			};
		},
	);
}
