import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * DELIBERATELY BAD: an example of how not to design a tool. Don't copy it.
 *
 * It does the same job as src/tools/create-note.ts and is never registered on
 * the server, so no client can see it. TOOL-COMPARISON.md explains what is wrong.
 */
export function registerBadCreateNote(server: McpServer, kv: KVNamespace): void {
	server.registerTool(
		// Vague name: nobody says "process data" when they want to save a note.
		"process_data",
		{
			// No title, no description and no annotations.
			// Loose schema: any text is accepted, and nothing says what it should hold.
			inputSchema: z.object({ data: z.string(), type: z.string().optional() }),
		},
		async ({ data, type }) => {
			// The key doesn't start with "note_", so list_notes would never find it.
			await kv.put(String(Date.now()), JSON.stringify({ data, type }));
			// No ID, so the model can't read or delete what it just saved.
			return { content: [{ type: "text", text: "ok" }] };
		},
	);
}
