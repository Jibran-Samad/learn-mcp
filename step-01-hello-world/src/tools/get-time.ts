import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const inputSchema = z.object({
	// No min(1): an empty or blank zone is treated like a missing one (UTC) in
	// the handler, instead of failing validation.
	timezone: z
		.string()
		.trim()
		.max(64)
		.optional()
		.describe(
			"Optional IANA time zone name, for example Asia/Karachi or Europe/London. Leave it out for UTC.",
		),
});

const outputSchema = z.object({
	timezone: z.string().describe("The time zone the time is shown in."),
	localTime: z.string().describe("The current date and time in that zone, readable by people."),
	isoUtc: z.string().describe("The same moment as an ISO 8601 UTC timestamp."),
	usedFallback: z
		.boolean()
		.describe("True when the requested time zone was not valid and UTC was used instead."),
	requestedTimezone: z.string().optional().describe("The time zone that was asked for, if any."),
});

// Intl throws a RangeError for a name it doesn't know, which is how we check
// a zone without keeping our own list.
function isValidTimeZone(timeZone: string): boolean {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone });
		return true;
	} catch {
		return false;
	}
}

export function registerGetTime(server: McpServer): void {
	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Returns the current date and time, in an IANA time zone such as Asia/Karachi if one is given, otherwise in UTC. If the zone is not a valid IANA name, it returns UTC and says so.",
			inputSchema,
			outputSchema,
			// The answer changes every call, so it is read-only but not idempotent.
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async (input) => {
			// After trim(), "" means the model sent nothing useful: treat it as missing.
			const timezone = input.timezone === "" ? undefined : input.timezone;
			const now = new Date();
			// A bad zone is a recoverable mistake, so we answer in UTC and say so plainly
			// instead of failing the call.
			const usedFallback = timezone !== undefined && !isValidTimeZone(timezone);
			const zone = timezone === undefined || usedFallback ? "UTC" : timezone;

			const localTime = new Intl.DateTimeFormat("en-GB", {
				timeZone: zone,
				dateStyle: "full",
				timeStyle: "long",
			}).format(now);

			const output = {
				timezone: zone,
				localTime,
				isoUtc: now.toISOString(),
				usedFallback,
				...(timezone === undefined ? null : { requestedTimezone: timezone }),
			};

			const text = usedFallback
				? `"${timezone}" is not a valid IANA time zone (for example Asia/Karachi), so here is the time in UTC: ${localTime}.`
				: `The current time in ${zone} is ${localTime}.`;

			return { content: [{ type: "text", text }], structuredContent: output };
		},
	);
}
