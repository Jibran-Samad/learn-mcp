# Step 01 notes: Hello World: A Minimal Remote MCP Server on Cloudflare

Live server: https://learn-mcp-step-01.jsk-dev.workers.dev/mcp
Route: FDE Hackathon
Hours: in class 4 · at home 4 · total 8

## What I built and how to run it

A minimal remote MCP server on Cloudflare Workers with two read-only tools:

- `greet`: takes a `name` (1 to 100 characters) and returns a greeting.
- `get_time`: takes an optional IANA `timezone` (for example `Asia/Karachi`) and returns the current time. If the zone is missing it uses UTC; if it is invalid it uses UTC and says so.

`/mcp` is served by Cloudflare's stateless `createMcpHandler` (`agents/mcp/server`) with MCP SDK v2 (`@modelcontextprotocol/server` 2.4.0). The handler is created once, in `src/index.ts`; for every request it calls `createServer()` in `src/server.ts`, which builds a new `McpServer` and registers the tools from `src/tools/`. Nothing about a request is kept in memory between requests.

Commands, run inside `step-01-hello-world/`:

| What                  | Command                                                                               |
| --------------------- | ------------------------------------------------------------------------------------- |
| Install               | `npm install`                                                                         |
| Type-check            | `npm run typecheck` (generates Worker types with `cf workers types`, then runs `tsc`) |
| Lint and format check | `npm run check`                                                                       |
| Tests                 | `npm test` (8 tests in the Workers runtime, including 20 concurrent `greet` calls)    |
| Run locally           | `npm run dev`, then point the MCP Inspector at `http://localhost:<port>/mcp`          |
| Deploy                | `npm run deploy` (needs `npx cf auth login` first)                                    |

Connected in Claude (Customize → Connectors → Add custom connector, no sign-in) and in ChatGPT (ChatGPT Plugins → Add custom MCP server, no authentication). Screenshots: `claude.png` and `chatgpt.png`.

## My decisions

- `get_time` falls back to UTC with a clear message instead of returning an error, so the model always gets an answer and learns the right zone name.
- One file per tool in `src/tools/`, because the server grows in later steps.
- Versions pinned: `agents` 0.37.1 with `@modelcontextprotocol/server` 2.4.0 (the version `agents` lists as its peer, not the newest), `cf` 1.2.0, TypeScript 7.1.2.
- Windows Smart App Control blocked Cloudflare's local runtime (`workerd.exe`) and the build tool, so I first ran the tools and tests in a cloud session, then turned Smart App Control off to deploy from my PC.
- Changed the account's `workers.dev` subdomain from `mail2jibran` to `jsk-dev`, so client-facing URLs don't show my email name.

I reviewed the available instructions and made decisions based on my understanding of the task. I retained the recommended approach where appropriate and made adjustments where necessary. Any changes or approaches I decided not to follow were based on their relevance, practicality, and suitability for the task.

(Add anything Claude proposed that you changed, refused or fixed, in your own words.)

## Practice

Practice:

## Reflection

- What I learned:Some prompts, a remote server versus a local one, why the server is built fresh for every request, how a tool's description guides the model, deploying with cfI learned the key concepts covered in this step and how to apply them practically.
- What was hard, and how I got past it:Windows Smart App Control blocking workerd.exe and the build tool, the cloud session, turning it off, the workers.dev subdomain, putting the test prompt in the wrong place at first. Understanding the instructions and translating the concepts into practical implementation was challenging. I addressed this by reviewing the instructions and working through the examples.
- What I will learn next on my own:Step 02's tool design, how Claude chooses between tools, or MCP auth. I will build on this foundation by exploring the next step and applying the concepts through practical exercises.
