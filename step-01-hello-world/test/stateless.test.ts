import { describe, expect, it } from "vitest";
import { callTool, listToolNames } from "./mcp-client.ts";

describe("stateless /mcp", () => {
	it("lists both tools without an initialize handshake", async () => {
		const names = await listToolNames();
		expect(names.sort()).toEqual(["get_time", "greet"]);
	});

	it("keeps 20 concurrent greet calls apart", async () => {
		const names = Array.from({ length: 20 }, (_, i) => `Customer ${i + 1}`);

		// Fire all 20 at once, each with its own JSON-RPC id, so they really overlap.
		const results = await Promise.all(names.map((name, i) => callTool("greet", { name }, i + 1)));

		results.forEach((result, i) => {
			expect(result.isError).toBeFalsy();
			expect(result.structuredContent).toEqual({
				name: names[i],
				greeting: `Hello, ${names[i]}! Welcome to Stockroom.`,
			});
			expect(result.content[0]?.text).toContain(names[i]);
		});
	});

	it("rejects an empty name with a clear error", async () => {
		const result = await callTool("greet", { name: "   " });
		expect(result.isError).toBe(true);
		expect(result.content[0]?.text).toContain("name must not be empty");
	});
});

describe("get_time", () => {
	it("uses a valid IANA time zone", async () => {
		const result = await callTool("get_time", { timezone: "Asia/Karachi" });
		expect(result.structuredContent).toMatchObject({
			timezone: "Asia/Karachi",
			usedFallback: false,
		});
		expect(result.content[0]?.text).toContain("Asia/Karachi");
	});

	it("defaults to UTC when no time zone is given", async () => {
		const result = await callTool("get_time", {});
		expect(result.structuredContent).toMatchObject({ timezone: "UTC", usedFallback: false });
		expect(result.structuredContent).not.toHaveProperty("requestedTimezone");
	});

	it("treats an empty or blank zone as missing", async () => {
		for (const timezone of ["", "   "]) {
			const result = await callTool("get_time", { timezone });
			expect(result.isError).toBeFalsy();
			expect(result.structuredContent).toMatchObject({ timezone: "UTC", usedFallback: false });
			expect(result.structuredContent).not.toHaveProperty("requestedTimezone");
		}
	});

	it("falls back to UTC and says so for an invalid zone", async () => {
		const result = await callTool("get_time", { timezone: "Mars/Olympus" });
		expect(result.isError).toBeFalsy();
		expect(result.structuredContent).toMatchObject({
			timezone: "UTC",
			usedFallback: true,
			requestedTimezone: "Mars/Olympus",
		});
		expect(result.content[0]?.text).toContain("not a valid IANA time zone");
	});

	it("returns a real ISO timestamp", async () => {
		const result = await callTool("get_time", {});
		const iso = String(result.structuredContent?.isoUtc);
		expect(Math.abs(Date.parse(iso) - Date.now())).toBeLessThan(60_000);
	});
});
