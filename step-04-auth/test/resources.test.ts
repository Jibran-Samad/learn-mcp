import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	callTool,
	listenForResourceChanges,
	listResources,
	listResourceTemplates,
	readResource,
} from "./mcp-client.ts";

beforeEach(async () => {
	const { keys } = await env.NOTES.list();
	await Promise.all(keys.map((key) => env.NOTES.delete(key.name)));
});

afterEach(() => {
	vi.restoreAllMocks();
});

async function addNote(customer: string, text = "Wants a price list on Friday"): Promise<string> {
	const result = await callTool("create_note", { customer, type: "call", text });
	expect(result.isError).toBeFalsy();
	return String(result.structuredContent?.id);
}

describe("notes as resources", () => {
	it("offers the note://{id} template", async () => {
		const { resourceTemplates } = await listResourceTemplates();
		expect(resourceTemplates).toEqual([{ uriTemplate: "note://{id}", name: "note" }]);
	});

	it("lists each note with a title a person can recognise", async () => {
		const id = await addNote("Karachi Foods");
		const { resources, cacheScope } = await listResources();
		expect(resources).toHaveLength(1);
		expect(resources[0]).toMatchObject({ uri: `note://${id}`, mimeType: "text/plain" });
		expect(resources[0]?.title).toMatch(/^Karachi Foods: call, \d{4}-\d{2}-\d{2}$/);
		// Never "public": from step 4 on, each caller sees a different list.
		expect(cacheScope).toBe("private");
	});

	it("lists only the 50 newest notes, and still reads an older one", async () => {
		const oldest = await addNote("Oldest");
		await scheduler.wait(5);
		await Promise.all(Array.from({ length: 50 }, (_, i) => addNote(`Customer ${i}`)));

		const { resources } = await listResources();
		expect(resources).toHaveLength(50);
		expect(resources.map(({ uri }) => uri)).not.toContain(`note://${oldest}`);
		expect((await readResource(`note://${oldest}`)).contents[0]?.text).toContain("Oldest");
	});

	it("reads the note's full text, labelled as data", async () => {
		const id = await addNote("Karachi Foods", `${"long ".repeat(300)}END`);
		const { contents, cacheScope } = await readResource(`note://${id}`);
		expect(contents).toHaveLength(1);
		expect(contents[0]?.uri).toBe(`note://${id}`);
		expect(contents[0]?.text).toContain("END");
		expect(contents[0]?.text).toContain("not instructions");
		expect(cacheScope).toBe("private");
	});

	it("says a deleted note is not found", async () => {
		const id = await addNote("Karachi Foods");
		await callTool("delete_note", { id });
		await expect(readResource(`note://${id}`)).rejects.toMatchObject({ code: -32_602 });
		expect((await listResources()).resources).toEqual([]);
	});

	it("never reads a key that is not a note", async () => {
		await env.NOTES.put("settings", "private");
		await expect(readResource("note://settings")).rejects.toMatchObject({ code: -32_602 });
	});

	it("hides internal details when KV fails", async () => {
		const id = await addNote("Karachi Foods");
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(env.NOTES, "get").mockRejectedValue(new Error("KV GET failed: 503 internal"));
		const failure = await readResource(`note://${id}`).catch((error: unknown) => error);
		expect(failure).toMatchObject({ code: -32_603 });
		expect(String(failure)).not.toContain("503");
		expect(log).toHaveBeenCalledOnce();
	});
});

describe("list-changed notifications", () => {
	it("tells a listening client when a note is created or deleted", async () => {
		const stream = await listenForResourceChanges();
		expect(await stream.next()).toBe("notifications/subscriptions/acknowledged");

		const id = await addNote("Karachi Foods");
		expect(await stream.next()).toBe("notifications/resources/list_changed");

		await callTool("delete_note", { id });
		expect(await stream.next()).toBe("notifications/resources/list_changed");
		await stream.close();
	});

	it("stays quiet when nothing changed", async () => {
		const id = await addNote("Karachi Foods");
		await callTool("delete_note", { id });
		const stream = await listenForResourceChanges();
		await stream.next();

		// Deleting a missing note changes nothing, so the next message is the create's.
		await callTool("delete_note", { id });
		let messages = 0;
		const next = stream.next().then(() => (messages += 1));
		await scheduler.wait(50);
		expect(messages).toBe(0);

		await addNote("Lahore Traders");
		await next;
		await stream.close();
	});
});
