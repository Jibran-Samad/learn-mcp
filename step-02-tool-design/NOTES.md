# Step 02 notes: Designing Good Tools

Live server: https://learn-mcp-step-02.jsk-dev.workers.dev/mcp
Route: FDE Hackathon
Hours: in class 2 · at home 2 · total 4

## What I built and how to run it

Four customer-note tools for Stockroom, the sales team's record of customer contact:

- `create_note`: saves a new note and returns its ID. It cannot change an existing note.
- `list_notes`: lists notes, newest first, with a short preview of each.
- `get_note`: opens one note and shows its full text.
- `delete_note`: permanently deletes one note by its ID.

Commands, run inside `step-02-tool-design/`: `npm install`, `npm run typecheck`, `npm run check`, `npm test`, `npm run dev`, `npm run deploy`.

## My decisions

- **Note fields:** each note has a customer (up to 80 characters), a type (call, visit, message or other) and text (up to 2,000 characters). The fixed list of types keeps notes consistent.
- **Workflow:** create, list, read, delete. The list shows only previews, so Claude opens a note when the full details are needed.
- **Deletion:** it cannot be undone, so it should happen only when the user asks for a particular note to be removed. I explicitly authorised the deletion of the Multan Stores note.

## Practice

Practice:
Answers to the 15 practice questions: _to be completed by me_

## Reflection

- What I learned: **Learned:** Claude uses a tool's name and description to decide when to use it, so the wording matters.
- What was hard, and how I got past it: **Hard:** In one test, Claude saved customer notes in its own memory instead of Stockroom. In a new chat, it used `create_note` correctly.
- What I will learn next on my own: **Next:** I want to learn how to test whether Claude picks the right tool every time.
