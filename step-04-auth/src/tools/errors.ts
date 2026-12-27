import type { CallToolResult } from "@modelcontextprotocol/server";

/**
 * An error the model can act on: say what went wrong, then what to do next.
 * isError tells the model the call failed, so it doesn't report success.
 */
export function toolError(text: string): CallToolResult {
	return { isError: true, content: [{ type: "text", text }] };
}

/**
 * Runs a tool and turns an unexpected failure, such as KV being unavailable,
 * into a tool error. The details go to our logs, never to the model: they mean
 * nothing to it and can expose how the server works inside.
 */
export async function orToolError(
	tool: string,
	whatToDo: string,
	run: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
	try {
		return await run();
	} catch (error) {
		console.error(`${tool} failed`, error);
		return toolError(`The notes store had a problem. ${whatToDo}`);
	}
}
