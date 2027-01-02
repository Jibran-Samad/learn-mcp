import { z } from "zod";

// The only file that reads and writes company memberships with SQL. A company is a
// tenant: Better Auth calls it an "organization" and keeps it in the organization
// and member tables.

export const roles = ["admin", "member"] as const;
export type Role = (typeof roles)[number];
export type Company = { id: string; name: string; role: string };

/** Better Auth's own limit on the size of a company, unless we change it. */
export const MAX_MEMBERS = 100;

export const memberSchema = z.object({
	name: z.string().describe("The person's name, as they typed it."),
	email: z.string().describe("The email they sign in with."),
	role: z.string().describe("admin or member."),
});

export type Member = z.infer<typeof memberSchema>;

export type Companies = {
	/** Every company a person belongs to, oldest first. */
	listFor(userId: string): Promise<Array<Company>>;
	/** The person's role in one company right now, or null if they are not in it. */
	roleOf(userId: string, companyId: string): Promise<string | null>;
	/** The people in one company, by name. Check that the caller is an admin first. */
	membersOf(companyId: string): Promise<Array<Member>>;
	/** Gives a person with no company one of their own, and returns their companies. */
	ensureOne(userId: string): Promise<Array<Company>>;
};

export function companiesIn(db: D1Database): Companies {
	async function listFor(userId: string): Promise<Array<Company>> {
		const { results } = await db
			.prepare(
				`SELECT organization.id, organization.name, member.role
				FROM member JOIN organization ON organization.id = member.organizationId
				WHERE member.userId = ?1
				ORDER BY member.createdAt, organization.id`,
			)
			.bind(userId)
			.all<Company>();
		return results;
	}

	return {
		listFor,

		async roleOf(userId, companyId) {
			return db
				.prepare("SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2")
				.bind(userId, companyId)
				.first<string>("role");
		},

		async membersOf(companyId) {
			const { results } = await db
				.prepare(
					`SELECT "user".name, "user".email, member.role
					FROM member JOIN "user" ON "user".id = member.userId
					WHERE member.organizationId = ?1
					ORDER BY "user".name, "user".email
					LIMIT ?2`,
				)
				.bind(companyId, MAX_MEMBERS)
				.all();
			return z.array(memberSchema).parse(results);
		},

		async ensureOne(userId) {
			const existing = await listFor(userId);
			if (existing.length > 0) {
				return existing;
			}

			const companyId = crypto.randomUUID();
			const now = new Date().toISOString();
			try {
				// D1 runs a batch as one transaction, so there is never a company without
				// its admin. The slug is unique, so two first sign-ins at the same moment
				// can't make two companies.
				await db.batch([
					db
						.prepare("INSERT INTO organization (id, name, slug, createdAt) VALUES (?1, ?2, ?3, ?4)")
						.bind(companyId, "Personal company", `personal-${userId}`, now),
					db
						.prepare(
							"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, 'admin', ?4)",
						)
						.bind(crypto.randomUUID(), companyId, userId, now),
				]);
			} catch (error) {
				// The other sign-in won. Use its company, or report a real failure.
				const created = await listFor(userId);
				if (created.length === 0) {
					throw error;
				}
				return created;
			}
			return listFor(userId);
		},
	};
}
