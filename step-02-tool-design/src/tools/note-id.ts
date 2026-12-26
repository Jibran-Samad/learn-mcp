import { z } from "zod";
import { NOTE_ID_PATTERN } from "../notes-store.ts";

// Shared by get_note and delete_note. The pattern also means a tool can only
// ever reach note keys, whatever else is stored in the namespace later.
export const noteIdSchema = z
	.string()
	.trim()
	.regex(NOTE_ID_PATTERN, "id must be a note ID exactly as returned by list_notes or create_note")
	.describe("The note's ID, exactly as returned by list_notes or create_note.");
