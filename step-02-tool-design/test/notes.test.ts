import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callTool, listToolNames } from "./mcp-client.ts";

// Tests use a local, simulated KV namespace, never the one in Cloudflare.
beforeEach(async () => {
	const { keys } = await env.NOTES.list();
	await Promise.all(keys.map((key) => env.NOTES.delete(key.name)));
});

async function textOf(name: string, args: Parameters<typeof callTool>[1]): Promise<string> {
	const result = await callTool(name, args);
	expect(result.isError).toBeFalsy();
	return result.content[0]?.text ?? "";
}

async function addNote(customer: string, text = "Wants a price list on Friday"): Promise<string> {
	const saved = await textOf("create_note", { customer, type: "call", text });
	return /note_\w+/.exec(saved)?.[0] ?? "";
}

describe("notes tools", () => {
	it("offers the four notes tools", async () => {
		const names = await listToolNames();
		expect(names.sort()).toEqual(["create_note", "delete_note", "get_note", "list_notes"]);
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
