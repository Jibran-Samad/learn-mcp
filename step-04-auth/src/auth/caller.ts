import { z } from "zod";
import { COMPANY_CLAIM } from "./auth.ts";
import type { Companies } from "./companies.ts";
import { roles } from "./companies.ts";

/** Who is calling. Made by the server for each request, never from a tool's input. */
export const callerSchema = z.object({
	userId: z.string().min(1),
	/** The company the user chose when they connected. */
	companyId: z.string().min(1),
	/** Their role in that company right now. */
	role: z.enum(roles),
});

export type Caller = z.infer<typeof callerSchema>;

const claimsSchema = z.object({ sub: z.string().min(1), [COMPANY_CLAIM]: z.string().min(1) });

/**
 * Turns the claims of a token that was already checked into a caller. The user and
 * the company come from the token, which nobody can change without breaking its
 * signature. The role is looked up every time, because it can change while the token
 * is still valid. Returns null when the person is no longer in the company.
 */
export async function identifyCaller(claims: object, companies: Companies): Promise<Caller | null> {
	const { sub: userId, [COMPANY_CLAIM]: companyId } = claimsSchema.parse(claims);
	const role = await companies.roleOf(userId, companyId);
	return role === null ? null : callerSchema.parse({ userId, companyId, role });
}
