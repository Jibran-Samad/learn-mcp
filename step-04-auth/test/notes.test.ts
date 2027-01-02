import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callTool, listTools } from "./mcp-client.ts";

// Tests use a local, simulated KV namespace, never the one in Cloudflare.
beforeEach(async () => {
	const { keys } = await env.NOTES.list();
	await Promise.all(keys.map((key) => env.NOTES.delete(key.name)));
});

afterEach(() => {
	vi.restoreAllMocks();
});

async function textOf(name: string, args: Parameters<typeof callTool>[1]): Promise<string> {
	const result = await callTool(name, args);
	expect(result.isError).toBeFalsy();
	return result.content[0]?.text ?? "";
}

async function errorOf(name: string, args: Parameters<typeof callTool>[1]): Promise<string> {
	const result = await callTool(name, args);
	expect(result.isError).toBe(true);
	return result.content[0]?.text ?? "";
}

async function addNote(customer: string, text = "Wants a price list on Friday"): Promise<string> {
	const result = await callTool("create_note", { customer, type: "call", text });
	expect(result.isError).toBeFalsy();
	return String(result.structuredContent?.id);
}

describe("notes tools", () => {
	it("offers the four notes tools and the member list", async () => {
		const names = (await listTools()).map((tool) => tool.name);
		expect(names.sort()).toEqual([
			"create_note",
			"delete_note",
			"get_note",
			"list_company_members",
			"list_notes",
		]);
	});

	it("keeps a note between separate requests", async () => {
		const id = await addNote("Karachi Foods");
		const text = await textOf("get_note", { id });
		expect(text).toContain("Karachi Foods");
		expect(text).toContain("Wants a price list on Friday");
	});

	it("keeps 20 notes created at the same time apart", async () => {
		const customers = Array.from({ length: 20 }, (_, i) => `Customer ${i + 1}.`);
		const ids = await Promise.all(customers.map((customer) => addNote(customer)));
		expect(new Set(ids).size).toBe(20);

		const texts = await Promise.all(ids.map((id) => textOf("get_note", { id })));
		texts.forEach((text, i) => {
			expect(text).toContain(customers[i]);
		});
	});

	it("deletes only the note it was given", async () => {
		const id = await addNote("Karachi Foods");
		const other = await addNote("Lahore Traders");
		expect(await textOf("delete_note", { id })).toContain("Deleted");

		expect(await env.NOTES.get(id)).toBeNull();
		expect(await textOf("get_note", { id: other })).toContain("Lahore Traders");
	});
});

describe("list_notes", () => {
	it("lists newest first, one page at a time", async () => {
		for (const customer of ["First", "Second", "Third"]) {
			await addNote(customer);
			// IDs sort by the millisecond, so make sure the clock moves on.
			await scheduler.wait(5);
		}

		const page1 = await textOf("list_notes", { limit: 2 });
		expect(page1.indexOf("Third")).toBeGreaterThan(-1);
		expect(page1.indexOf("Third")).toBeLessThan(page1.indexOf("Second"));
		expect(page1).not.toContain("First");

		const cursor = /cursor: (\S+)/.exec(page1)?.[1] ?? "";
		const page2 = await textOf("list_notes", { limit: 2, cursor });
		expect(page2).toContain("First");
		expect(page2).not.toContain("Second");
	});

	it("shows a short preview, not the full text", async () => {
		await addNote("Karachi Foods", `${"long ".repeat(300)}END`);
		const text = await textOf("list_notes", {});
		expect(text).toContain("long long");
		expect(text).not.toContain("END");
	});

	it("stores the longest allowed note without passing KV's metadata limit", async () => {
		// Each \u0001 becomes six bytes in JSON, the worst case for the 1,024-byte limit.
		const id = await addNote("\u0001".repeat(80), "\u0001".repeat(2000));
		expect(id).toMatch(/^note_/);
	});

	it("says so when there are no notes", async () => {
		expect(await textOf("list_notes", {})).toBe("There are no notes to show.");
	});
});

describe("structured output", () => {
	it("returns the same note as data and as text", async () => {
		const id = await addNote("Karachi Foods");
		const result = await callTool("get_note", { id });
		expect(result.structuredContent).toMatchObject({
			id,
			customer: "Karachi Foods",
			type: "call",
			text: "Wants a price list on Friday",
		});
		expect(result.content[0]?.text).toContain("Wants a price list on Friday");
	});

	it("gives the next page's cursor as data, and none on the last page", async () => {
		await addNote("First");
		await addNote("Second");
		const page1 = await callTool("list_notes", { limit: 1 });
		expect(page1.structuredContent?.notes).toHaveLength(1);

		const cursor = String(page1.structuredContent?.nextCursor);
		const page2 = await callTool("list_notes", { limit: 1, cursor });
		expect(page2.structuredContent?.notes).toHaveLength(1);
		expect(page2.structuredContent).not.toHaveProperty("nextCursor");
	});

	it("does not send the text back after saving", async () => {
		const result = await callTool("create_note", { customer: "A", type: "visit", text: "B" });
		expect(result.structuredContent).toMatchObject({ customer: "A", type: "visit" });
		expect(result.structuredContent).not.toHaveProperty("text");
	});

	it("says which note was deleted", async () => {
		const id = await addNote("Karachi Foods");
		const result = await callTool("delete_note", { id });
		expect(result.structuredContent).toEqual({ id, customer: "Karachi Foods", type: "call" });
	});

	it("marks a missing note as an error", async () => {
		const id = await addNote("Karachi Foods");
		await callTool("delete_note", { id });
		expect((await callTool("get_note", { id })).isError).toBe(true);
		expect((await callTool("delete_note", { id })).isError).toBe(true);
	});
});

describe("annotations", () => {
	it("tells clients which tools are safe and which delete", async () => {
		const tools = await listTools();
		const hints = Object.fromEntries(
			tools.map(({ name, annotations }) => [
				name,
				{ readOnly: annotations?.readOnlyHint, destructive: annotations?.destructiveHint },
			]),
		);
		expect(hints).toEqual({
			list_notes: { readOnly: true, destructive: false },
			get_note: { readOnly: true, destructive: false },
			create_note: { readOnly: false, destructive: false },
			delete_note: { readOnly: false, destructive: true },
			list_company_members: { readOnly: true, destructive: false },
		});
		for (const tool of tools) {
			expect(tool.title).toBeTruthy();
			expect(tool.outputSchema).toBeDefined();
			expect(tool.annotations?.openWorldHint).toBe(false);
		}
	});
});

describe("errors say what to do next", () => {
	it.each(["get_note", "delete_note"])(
		"%s points to list_notes for an unknown ID",
		async (name) => {
			const id = await addNote("Karachi Foods");
			await callTool("delete_note", { id });
			const text = await errorOf(name, { id });
			expect(text).toContain(id);
			expect(text).toContain("list_notes");
		},
	);

	it("points to list_notes when the ID is really a name", async () => {
		expect(await errorOf("get_note", { id: "Karachi Foods" })).toContain("list_notes");
	});

	it("tells the model to ask the user for missing text", async () => {
		const text = await errorOf("create_note", { customer: "Karachi Foods", type: "call" });
		expect(text).toContain("text is required");
	});

	it("names the allowed types", async () => {
		const args = { customer: "Karachi Foods", type: "phone call", text: "Price list" };
		expect(await errorOf("create_note", args)).toMatch(/call.*visit.*message.*other/);
	});

	it("does not call a wrong cursor an empty notebook", async () => {
		await addNote("Karachi Foods");
		const text = await errorOf("list_notes", { cursor: "made-up" });
		expect(text).toContain("without a cursor");
	});

	it("hides internal details when KV fails, and warns against saving twice", async () => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(env.NOTES, "put").mockRejectedValue(new Error("KV PUT failed: 503 internal"));

		const args = { customer: "Karachi Foods", type: "call", text: "Price list" };
		const text = await errorOf("create_note", args);
		expect(text).toContain("before trying again");
		expect(text).not.toContain("503");
		expect(log).toHaveBeenCalledOnce();
	});
});

describe("input schemas refuse bad calls", () => {
	const good = { customer: "Karachi Foods", type: "call", text: "Wants a price list" };

	it.each([
		["a blank customer", "create_note", { ...good, customer: "   " }],
		["a type that is not in the list", "create_note", { ...good, type: "phone call" }],
		["text over 2,000 characters", "create_note", { ...good, text: "x".repeat(2001) }],
		["a missing field", "create_note", { customer: "Karachi Foods", type: "call" }],
		["an ID that is not a note ID", "get_note", { id: "Karachi Foods" }],
		["a delete without a real ID", "delete_note", { id: "all" }],
		["a page over 50 notes", "list_notes", { limit: 51 }],
	])("%s", async (_case, name, args) => {
		const result = await callTool(name, args);
		expect(result.isError).toBe(true);
	});

	it("saves nothing when a call is refused", async () => {
		await callTool("create_note", { ...good, type: "phone call" });
		expect((await env.NOTES.list()).keys).toHaveLength(0);
	});
});
