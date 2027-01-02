import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Notes } from "../notes-store.ts";
import { noteSchema } from "../notes-store.ts";
import { orToolError, toolError } from "./errors.ts";
import { noteIdSchema } from "./note-id.ts";

// One note per call, by ID only: there is no "delete all" for a wrong call to reach.
const inputSchema = z.object({ id: noteIdSchema });

const outputSchema = noteSchema
	.pick({ id: true, customer: true, type: true })
	.describe("The note that was deleted.");

export function registerDeleteNote(
	server: McpServer,
	notes: Notes,
	onNotesChanged: () => void,
): void {
	server.registerTool(
		"delete_note",
		{
			title: "Delete a customer note",
			description:
				"Permanently deletes one customer note from Stockroom by its ID. This cannot be undone. Use it only when the user asks to delete, remove or get rid of a particular note. If you don't have the ID, list_notes gives it.",
			inputSchema,
			outputSchema,
			// Removes data for good, so a client should ask the user first. A second call
			// for the same ID changes nothing more, which is what idempotent means.
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		({ id }) =>
			orToolError(
				"delete_note",
				"The note may not be deleted. Use get_note to check.",
				async () => {
					const note = await notes.remove(id);
					if (note === null) {
						return toolError(
							`No note has the ID ${id}, so nothing was deleted. It may already be gone. Use list_notes to find the right ID.`,
						);
					}
					onNotesChanged();
					const { customer, type } = note;
					return {
						content: [{ type: "text", text: `Deleted the ${type} note for ${customer} (${id}).` }],
						structuredContent: { id, customer, type },
					};
				},
			),
	);
}
