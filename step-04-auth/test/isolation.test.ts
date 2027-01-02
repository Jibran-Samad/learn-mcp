import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notesOf } from "../src/notes-store.ts";
import { Browser, CLAUDE, connect, readClaims } from "./browser.ts";
import {
	callTool,
	listenForResourceChanges,
	listResources,
	McpError,
	readResource,
} from "./mcp-client.ts";

type Person = { token: string; userId: string; companyId: string; email: string };

async function newPerson(name: string): Promise<Person> {
	const browser = new Browser(name);
	const { access_token: token } = await connect(browser);
	const { sub: userId, org_id: companyId } = readClaims(token);
	return { token, userId, companyId, email: browser.email };
}

let ana: Person;
let ben: Person;

beforeAll(async () => {
	vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(CLAUDE));
	ana = await newPerson("ana");
	ben = await newPerson("ben");
});

beforeEach(async () => {
	const { keys } = await env.NOTES.list();
	await Promise.all(keys.map((key) => env.NOTES.delete(key.name)));
});

const note = { customer: "Karachi Foods", type: "call", text: "Ana's secret price" };

async function addNote(person: Person): Promise<string> {
	const result = await callTool("create_note", note, 1, person.token);
	expect(result.isError).toBeFalsy();
	return String(result.structuredContent?.["id"]);
}

describe("one user can't reach another user's notes", () => {
	it("stores a note under its company and owner", async () => {
		const id = await addNote(ana);
		const { keys } = await env.NOTES.list();
		expect(keys.map(({ name }) => name)).toEqual([
			`org:${ana.companyId}:user:${ana.userId}:note:${id}`,
		]);
	});

	it("doesn't list, read or delete it, even with the right ID", async () => {
		const id = await addNote(ana);

		const list = await callTool("list_notes", {}, 1, ben.token);
		expect(list.structuredContent?.["notes"]).toEqual([]);

		const read = await callTool("get_note", { id }, 1, ben.token);
		expect(read.isError).toBe(true);
		expect(JSON.stringify(read)).not.toContain("secret");

		const remove = await callTool("delete_note", { id }, 1, ben.token);
		expect(remove.isError).toBe(true);

		// Ana's note is still there, and a stranger's ID looks the same as a missing one.
		expect((await callTool("get_note", { id }, 1, ana.token)).isError).toBeFalsy();
		const missing = `${id.slice(0, -8)}00000000`;
		const unknown = await callTool("get_note", { id: missing }, 1, ben.token);
		expect(read.content[0]?.text.replace(id, "")).toBe(
			unknown.content[0]?.text.replace(missing, ""),
		);
	});

	it("doesn't offer it as a resource", async () => {
		const id = await addNote(ana);
		expect((await listResources(ben.token)).resources).toEqual([]);
		await expect(readResource(`note://${id}`, ben.token)).rejects.toThrow(McpError);
		expect((await listResources(ana.token)).resources).toHaveLength(1);
	});

	it("doesn't leak through another user's page cursor", async () => {
		await addNote(ana);
		await addNote(ana);
		const first = await callTool("list_notes", { limit: 1 }, 1, ana.token);
		const cursor = String(first.structuredContent?.["nextCursor"]);
		const stolen = await callTool("list_notes", { limit: 50, cursor }, 1, ben.token);
		expect(JSON.stringify(stolen)).not.toContain("Karachi");
	});

	it("keeps one person's notes in two companies apart", async () => {
		await addNote(ana);
		const elsewhere = notesOf(env.NOTES, { userId: ana.userId, companyId: ben.companyId });
		expect((await elsewhere.list({ limit: 50 })).notes).toEqual([]);
	});

	it("doesn't tell others that a note was saved", async () => {
		const stream = await listenForResourceChanges(ben.token);
		await stream.next();
		let heard = 0;
		const next = stream.next().then(() => (heard += 1));

		await addNote(ana);
		await scheduler.wait(50);
		expect(heard).toBe(0);

		await addNote(ben);
		await next;
		await stream.close();
	});
});

describe("list_company_members", () => {
	it("shows an admin only their own company", async () => {
		const result = await callTool("list_company_members", {}, 1, ana.token);
		expect(result.structuredContent).toEqual({
			members: [{ name: "Test Person", email: ana.email, role: "admin" }],
		});
	});

	it("refuses a member, and an admin right after they are demoted", async () => {
		const cat = await newPerson("cat");
		expect((await callTool("list_company_members", {}, 1, cat.token)).isError).toBeFalsy();

		await env.AUTH_DB.prepare("UPDATE member SET role = 'member' WHERE userId = ?1")
			.bind(cat.userId)
			.run();
		const refused = await callTool("list_company_members", {}, 1, cat.token);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("403 Forbidden");
		expect(JSON.stringify(refused)).not.toContain(cat.email);

		// A member can still use their own notes.
		await addNote(cat);
	});

	it("ignores a company named in the input", async () => {
		const result = await callTool(
			"list_company_members",
			{ companyId: ben.companyId, org_id: ben.companyId },
			1,
			ana.token,
		).catch(String);
		expect(JSON.stringify(result)).not.toContain(ben.email);
	});
});
