import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./auth/auth.ts";

// Used only by Better Auth's command-line tool to write the SQL for our tables
// (npm run auth:generate). The tool can't open a D1 database, so it gets an empty
// SQLite one in memory. The Worker never loads this file.
const unused = () => Promise.reject(new Error("Not available while generating the schema."));

export const auth = createAuth({
	database: new DatabaseSync(":memory:"),
	companies: { listFor: unused, roleOf: unused, membersOf: unused, ensureOne: unused },
	baseURL: "http://localhost",
	secret: "only-for-generating-the-schema-never-a-real-secret",
});
