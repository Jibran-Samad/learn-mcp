import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { noteSchema, noteTypes, saveNote } from "../notes-store.ts";
import { orToolError } from "./errors.ts";

// Each message is written for the model: it says what is wrong and what is allowed.
const inputSchema = z.object({
	customer: z
		.string("customer is required. If the user did not name one, ask them")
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
		.string("text is required. If the user did not say what to note, ask them")
		.trim()
		.min(1, "text must not be empty")
		.max(2000, "text must be 2,000 characters or fewer")
		.describe(
			"What to remember, including people and dates, for example: Ali wants a price list on Friday.",
		),
});

// The model just sent the text, so sending it back would only fill its context.
const outputSchema = noteSchema.omit({ text: true });

export function registerCreateNote(server: McpServer, kv: KVNamespace): void {
	server.registerTool(
		"create_note",
		{
			title: "Add a customer note",
			description:
				"Adds a new customer account note and returns its ID. Use it when the user wants to add, save, write down or log a note about a customer, such as a call or a visit. It always creates a new note and cannot change an existing one.",
			inputSchema,
			outputSchema,
			// Writes, but only adds: it never changes or removes a note. Calling it twice
			// saves two notes, so it is not idempotent.
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		(input) =>
			// Trying again blindly could save the same note twice, so check first.
			orToolError(
				"create_note",
				"The note may not be saved. Use list_notes to check before trying again.",
				async () => {
					const note = await saveNote(kv, input);
					const { text: _text, ...saved } = note;
					return {
						content: [
							{
								type: "text",
								text: `Saved a ${note.type} note for ${note.customer}. ID: ${note.id}`,
							},
						],
						structuredContent: saved,
					};
				},
			),
	);
}
