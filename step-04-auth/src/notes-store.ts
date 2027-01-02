import { z } from "zod";
import type { Caller } from "./auth/caller.ts";

// The only file that touches KV. The tools call these functions, so the storage
// can change later (step 5 moves business data to Postgres) without rewriting them.

export const noteTypes = ["call", "visit", "message", "other"] as const;

export const NOTE_ID_PATTERN = /^note_\d{13}[0-9a-f]{8}$/;

export const noteSchema = z.object({
	id: z
		.string()
		.regex(NOTE_ID_PATTERN)
		.describe("The note's ID, used by get_note and delete_note."),
	customer: z.string().describe("The customer business, as typed by a user."),
	type: z.enum(noteTypes).describe("How the contact happened."),
	text: z.string().describe("The full note, as typed by a user."),
	createdAt: z.iso.datetime().describe("When the note was saved, as an ISO 8601 UTC timestamp."),
});

export type Note = z.infer<typeof noteSchema>;
export type NewNote = Pick<Note, "customer" | "type" | "text">;

export const noteSummarySchema = noteSchema.omit({ text: true }).extend({
	preview: z.string().describe("The first 60 characters of the note, as typed by a user."),
});

export type NoteSummary = z.infer<typeof noteSummarySchema>;
export type NotePage = { notes: Array<NoteSummary>; nextCursor?: string };

const PREVIEW_CHARACTERS = 60;
const MAX_TIMESTAMP = 9_999_999_999_999;

// KV lists keys in alphabetical order only. Counting down from a large number
// makes newer notes sort first, so list_notes needs no sorting of its own.
function newNoteId(now: Date): string {
	const countdown = String(MAX_TIMESTAMP - now.getTime()).padStart(13, "0");
	return `note_${countdown}${crypto.randomUUID().slice(0, 8)}`;
}

function preview(text: string): string {
	// Array.from splits by code point, so a simple emoji is never cut in half.
	const characters = Array.from(text.replaceAll(/\s+/g, " "));
	return characters.length > PREVIEW_CHARACTERS
		? `${characters.slice(0, PREVIEW_CHARACTERS).join("")}…`
		: characters.join("");
}

/** One person's notes in one company. There is no way to reach anyone else's from here. */
export type Notes = {
	save(input: NewNote): Promise<Note>;
	read(id: string): Promise<Note | null>;
	list(options: { limit: number; cursor?: string }): Promise<NotePage>;
	/** Deletes a note and returns it, or null if there was none. */
	remove(id: string): Promise<Note | null>;
};

// Every key starts with the company and then the owner. An ID with a ":" in it could
// make one person's keys look like another's, so refuse it.
function ownerPrefix({ companyId, userId }: Pick<Caller, "companyId" | "userId">): string {
	if (companyId.includes(":") || userId.includes(":")) {
		throw new Error("A company or user ID must not contain a colon.");
	}
	return `org:${companyId}:user:${userId}:note:`;
}

/**
 * Opens the caller's own notes. The tools get this object instead of KV, so a tool
 * can't forget to check the owner: another person's note simply isn't in here.
 */
export function notesOf(kv: KVNamespace, caller: Pick<Caller, "companyId" | "userId">): Notes {
	const prefix = ownerPrefix(caller);

	async function read(id: string): Promise<Note | null> {
		const stored = await kv.get(prefix + id, "json");
		return stored === null ? null : noteSchema.parse(stored);
	}

	return {
		read,

		async save(input) {
			const now = new Date();
			const note: Note = { id: newNoteId(now), ...input, createdAt: now.toISOString() };

			// KV returns metadata with every listed key, so a list needs one read instead
			// of one per note. Metadata is limited to 1,024 bytes, hence the short preview.
			const { text, id, ...rest } = note;
			await kv.put(prefix + id, JSON.stringify(note), {
				metadata: { ...rest, preview: preview(text) },
			});
			return note;
		},

		async list(options) {
			const page = await kv.list<Omit<NoteSummary, "id">>({ prefix, ...options });
			const notes = page.keys
				// The cursor comes from outside, so never trust it to stay inside the prefix.
				.filter((key) => key.name.startsWith(prefix))
				.map((key) =>
					noteSummarySchema.parse({ ...key.metadata, id: key.name.slice(prefix.length) }),
				);
			return page.list_complete ? { notes } : { notes, nextCursor: page.cursor };
		},

		async remove(id) {
			// KV's own delete never says whether there was anything to delete.
			const note = await read(id);
			if (note !== null) {
				await kv.delete(prefix + id);
			}
			return note;
		},
	};
}
