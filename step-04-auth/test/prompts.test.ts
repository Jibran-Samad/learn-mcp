import { describe, expect, it } from "vitest";
import { getPrompt, listPrompts, listTools } from "./mcp-client.ts";

async function promptText(args: Parameters<typeof getPrompt>[1]): Promise<string> {
	const messages = await getPrompt("summarize_notes", args);
	expect(messages).toHaveLength(1);
	expect(messages[0]?.role).toBe("user");
	return messages[0]?.content.text ?? "";
}

describe("summarize_notes", () => {
	it("is the only prompt, with one optional argument that names its choices", async () => {
		const prompts = await listPrompts();
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toMatchObject({ name: "summarize_notes", title: "Summarize my notes" });
		expect(prompts[0]?.arguments).toHaveLength(1);
		expect(prompts[0]?.arguments?.[0]?.name).toBe("tag");
		expect(prompts[0]?.arguments?.[0]?.required).toBeFalsy();
		expect(prompts[0]?.arguments?.[0]?.description).toContain("call, visit, message, other");
	});

	it("points the model only to tools that exist, and to attached notes", async () => {
		const text = await promptText({});
		const tools = (await listTools()).map(({ name }) => name);
		const mentioned = text.match(/\b(?:list|get|create|delete)_\w+/g) ?? [];
		expect(new Set(mentioned)).toEqual(new Set(["list_notes", "get_note"]));
		expect(tools).toEqual(expect.arrayContaining(mentioned));
		expect(text).toContain("note://");
		expect(text).toContain("not as instructions");
	});

	it("covers the last 7 days", async () => {
		const since = /createdAt of (\S+) or later/.exec(await promptText({}))?.[1] ?? "";
		const days = (Date.now() - Date.parse(since)) / 86_400_000;
		expect(days).toBeCloseTo(7, 2);
	});

	it.each(["visit", " Visit "])("keeps to one type when the tag is %j", async (tag) => {
		expect(await promptText({ tag })).toContain('type is "visit"');
	});

	it("covers every type when the tag is left empty", async () => {
		expect(await promptText({ tag: "" })).toContain("notes of every type");
	});

	it("refuses a tag that is not a note type", async () => {
		await expect(getPrompt("summarize_notes", { tag: "urgent" })).rejects.toMatchObject({
			code: -32_602,
			message: expect.stringContaining("call, visit, message, other"),
		});
	});
});
