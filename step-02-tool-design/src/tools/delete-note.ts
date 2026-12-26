import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { removeNote } from "../notes-store.ts";
import { noteIdSchema } from "./note-id.ts";

// One note per call, by ID only: there is no "delete all" for a wrong call to reach.
const inputSchema = z.object({ id: noteIdSchema });

export function registerDeleteNote(server: McpServer, kv: KVNamespace): void {
	server.registerTool(
		"delete_note",
		{
			title: "Delete a customer note",
			description:
				"Permanently deletes one customer account note by its ID. This cannot be undone. Use it only when the user asks to delete or remove a particular note. If you don't have the ID, list_notes gives it.",
			inputSchema,
		},
		async ({ id }) => {
			const note = await removeNote(kv, id);
			const text =
				note === null
					? `Note ${id} was not found, so nothing was deleted.`
					: `Deleted the ${note.type} note for ${note.customer} (${id}).`;
			return { content: [{ type: "text", text }] };
		},
	);
}
