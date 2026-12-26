import { z } from "zod";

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

const PREFIX = "note_";
const PREVIEW_CHARACTERS = 60;
const MAX_TIMESTAMP = 9_999_999_999_999;

// KV lists keys in alphabetical order only. Counting down from a large number
// makes newer notes sort first, so list_notes needs no sorting of its own.
function newNoteId(now: Date): string {
	const countdown = String(MAX_TIMESTAMP - now.getTime()).padStart(13, "0");
	return `${PREFIX}${countdown}${crypto.randomUUID().slice(0, 8)}`;
}

function preview(text: string): string {
	// Array.from splits by code point, so a simple emoji is never cut in half.
	const characters = Array.from(text.replaceAll(/\s+/g, " "));
	return characters.length > PREVIEW_CHARACTERS
		? `${characters.slice(0, PREVIEW_CHARACTERS).join("")}…`
		: characters.join("");
}

export async function saveNote(kv: KVNamespace, input: NewNote): Promise<Note> {
	const now = new Date();
	const note: Note = { id: newNoteId(now), ...input, createdAt: now.toISOString() };

	// KV returns metadata with every listed key, so a list needs one read instead
	// of one per note. Metadata is limited to 1,024 bytes, hence the short preview.
	const { text, id, ...rest } = note;
	await kv.put(id, JSON.stringify(note), { metadata: { ...rest, preview: preview(text) } });
	return note;
}

export async function readNote(kv: KVNamespace, id: string): Promise<Note | null> {
	const stored = await kv.get(id, "json");
	return stored === null ? null : noteSchema.parse(stored);
}

export async function listNotes(
	kv: KVNamespace,
	options: { limit: number; cursor?: string },
): Promise<NotePage> {
	const page = await kv.list<Omit<NoteSummary, "id">>({ prefix: PREFIX, ...options });
	const notes = page.keys.map((key) => noteSummarySchema.parse({ ...key.metadata, id: key.name }));
	return page.list_complete ? { notes } : { notes, nextCursor: page.cursor };
}

/** Deletes a note and returns it, or null if there was none. KV's own delete never says which. */
export async function removeNote(kv: KVNamespace, id: string): Promise<Note | null> {
	const note = await readNote(kv, id);
	if (note !== null) {
		await kv.delete(id);
	}
	return note;
}
