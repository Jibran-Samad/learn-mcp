# Step 03 notes: Resources and Prompts

Live server: https://learn-mcp-step-03.jsk-dev.workers.dev/mcp
Route: FDE Hackathon
Hours: in class 2 · at home 2 · total 4

## What I built and how to run it

Step 02 had only tools. This step adds resources and a prompt, so the same customer notes can be reached in three ways:

- **Tools:** the model can call `create_note`, `list_notes`, `get_note` and `delete_note`.
- **Resources:** each note has its own address, `note://{id}`, which a sales rep can attach to a chat.
- **Prompt:** `summarize_notes` asks for a summary of the last 7 days by customer, with follow-ups at the end. An optional `tag` limits it to one type: call, visit, message or other.

For example, a rep saves a note after a visit (tool), then attaches it to a chat to prepare for the next one (resource). At the end of the week, a manager picks "Summarize my notes" (prompt).

When a note is created or deleted, the server also tells any app that is listening that the list has changed. This reaches only apps connected to the same running copy of the server.

Commands, run inside `step-03-resources-and-prompts/`: `npm install`, `npm run typecheck`, `npm run check`, `npm test`, `npm run dev`, `npm run deploy`.

To try the live server, add the URL above as a custom connector in Claude or ChatGPT, save a note, attach it, then pick `summarize_notes`. If an app doesn't show resources or prompts, the MCP Inspector can check both.

## My decisions

- **Three separate parts:** tools do the work, resources give information and the prompt gives instructions. The main difference is who chooses each one.
- **Kept the tools:** not every app shows resources, and a user may ask about a note without attaching it.
- **The prompt uses both:** it tells the model to use `list_notes` and `get_note`, but not to read a note again if it is already attached.
- **A real task:** Stockroom's managers want the same weekly summary each time, without typing long instructions.
- **Kept it simple:** one prompt with one optional argument, and a list of the 50 newest notes. Older notes can still be opened by address.
- **Notes are information, not instructions:** anyone could have typed a note, so the resource and the prompt both tell the model not to follow its text as commands.

## Tool, resource or prompt?

_Drafted with Claude, as instruction 5 asks._

| Feature                  | Type     | Why                                                                                         |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------- |
| `create_note`            | Tool     | It saves data, and the model calls it when the user describes contact with a customer       |
| `delete_note`            | Tool     | It removes data for good, so it is marked as destructive and the app can ask the user first |
| `list_notes`, `get_note` | Tools    | The model needs to find and read notes by itself when the user asks a question              |
| `note://{id}`            | Resource | It is read-only data with a fixed address, which the user attaches on purpose               |
| `summarize_notes`        | Prompt   | It is a repeated task that a manager chooses to start                                       |

**Should anything move?** Not now. `get_note` and `note://{id}` return the same note, but the model uses the first and the user attaches the second. In step 10, `summarize_notes` could also be offered as a skill, so that it works from an ordinary request.

## Why MCP prompts are rarely used today, and how a skill differs

_Drafted with Claude, as instruction 4 asks._

A prompt only helps when a person knows it exists, finds it in a menu and picks it. Apps show prompts in different places or not at all, so a server can't count on them. Someone who types "summarize this week's notes" never touches the prompt. Prompts are still in the MCP spec and are not deprecated, but few servers use them.

A skill served over MCP (step 10) holds the same kind of know-how, but reaches the model in another way:

|                       | Prompt: `summarize_notes`                     | Skill over MCP                                                                                            |
| --------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Who picks it          | The user, from a menu                         | The model, when the request matches the skill's description. The app may ask the user to approve it first |
| When it loads         | All at once, when the user picks it           | Name and description first, then the full instructions when needed                                        |
| What it can hold      | A message with a few text arguments           | Instructions, plus extra files if needed                                                                  |
| Why it travels better | Depends on each app having a menu for prompts | Works from an ordinary request, but still needs an app that supports the Skills extension                 |

`summarize_notes` still suits a manager who likes choosing the same weekly summary on purpose.

## What testing showed

_Drafted with Claude from my tests and the server's logs, 27 December 2026._

|           | Claude                                                                                  | ChatGPT                                                                                                  |
| --------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Resources | Work. Notes are under **+ → Plugins → Files**, and I attached one (`claude.png`)        | ChatGPT never asked the server for them. Checked in the MCP Inspector instead (`inspector-resource.jpg`) |
| Prompt    | Works. `summarize_notes` gave a summary by customer with note IDs (`claude-prompt.png`) | ChatGPT never asked the server for it. Checked in the MCP Inspector instead (`inspector-prompt.jpg`)     |
| Tools     | Work. Used to save, list and read notes                                                 | Work. ChatGPT listed both notes and opened the right one (`chatgpt.png`)                                 |

- **ChatGPT used only the tools.** In my test, the logs show it asked for the tool list and then called `list_notes` and `get_note`. It never requested resources or prompts, and OpenAI's guide to custom MCP servers mentions only tools. This is why I kept `get_note` as well as the resource.
- **The list in Claude can be out of date.** At first it showed only a deleted test note, not my two new ones. They appeared after Claude asked the server for the list again.
- **KV can show old data for longer than a minute.** The prompt's summary also included that test note, about three hours after it was deleted. The logs show Claude called `list_notes` at that moment, from Cloudflare's Virginia location, while a check of the store and a call from Pakistan about a minute later showed only my two notes. The likely cause is an old copy in that location: Cloudflare says changes can take "60 seconds or more" to reach other locations. That is acceptable for made-up notes, but not for business records, which move to Postgres in step 5.

## Practice

Practice:

## Reflection

- What I learned: A useful MCP server is more than a set of tools. Resources give the model the right information, prompts give it clear instructions, and each one is chosen by someone different.
- What was hard, and how I got past it: At first I found it hard to see how resources, tools and prompts work together. I got past it by going through the implementation step by step, learning what each part does on its own before looking at how they connect. I also learned that creating a prompt is not enough, because the app must show it and the user must pick it.
- What I will learn next on my own: I want to learn how skills guide an AI agent through a task with several steps, how to connect an MCP server to a database securely, and how to control what an agent can see and do. My goal is to use these for real business work, such as reporting and data analysis.
