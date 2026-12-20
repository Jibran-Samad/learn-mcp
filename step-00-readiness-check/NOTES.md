# Step 00: Readiness check

Route: FDE Hackathon
Hours: in class 2 · at home 6 · total 8

## Tool versions
- node: v26.15.0
- npm: 11.21.3
- git: 2.55.0.windows.3
- cf: 1.2.0
- Bootcamp skills: work-checker and practice-questions installed, both self-tests pass (38/38, 29/29)

## The seven checks
| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Yes | Synced fork, committed, tagged step-00-done and pushed in GitHub Desktop |
| 2. The terminal | Yes | None needed |
| 3. Reading TypeScript | Yes | None needed |
| 4. HTTP, JSON and APIs | Yes | None needed |
| 5. SQL basics | Yes | None needed |
| 6. Keeping secrets safe | Yes, after a correction | Deployed secrets use `npx cf workers secrets update`, not Wrangler |
| 7. Working with Claude in a Claude project | Yes | Added my GitHub fork to the project |

## Reflection
- What I learned:Git: intalling skills and making accounts over cloudflare, neon.keeping a fork synced with upstream, deleting a committed file properly, and using git mv for a capital-letter rename that Windows ignores.
Terminal: an $env: variable lives only in its own window, so secrets belong in .dev.vars.
TypeScript: Zod rejects bad input before any work happens, and await waits for a network reply.
HTTP: status codes (200, 404, 401 vs 403), JSON headers and bearer tokens.
SQL: WHERE filters rows before GROUP BY, and primary keys are linked by foreign keys.
Secrets: if a key leaks, rotate it first. Deployed secrets are set with npx cf workers secrets update, not Wrangler.
Claude: skills, project settings and staying in control of every commit.
- What was hard and how I got past it:What was hard and how I got past it: Connecting GIT, cloning repository,Renaming notes.md to NOTES.md did nothing at first, because Windows ignores a change of capital letters. Using git mv made git record the rename. I also wrote the old wrangler secret put command for secrets, then learned this bootcamp uses npx cf workers secrets update, and that I run it myself so keys never go into a chat.
- What I will learn next on my own:How an MCP server works over streamable HTTP on a Cloudflare Worker (createMcpHandler, tools and Zod schemas), and the cf CLI for deploying. I'll also review SQL HAVING and how 401 vs 403 auth errors work, since Step 4 adds Better Auth tokens.
