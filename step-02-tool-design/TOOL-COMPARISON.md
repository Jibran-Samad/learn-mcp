# A bad tool and a good one

Both tools save a customer note. The bad one is [`src/examples/bad-create-note.ts`](src/examples/bad-create-note.ts), which is never registered on the server. The good one is [`src/tools/create-note.ts`](src/tools/create-note.ts).

## What the model sees

The model never reads our code. It chooses a tool from the name, description and schema alone.

**Bad:** this is everything it gets.

```text
process_data
  data: string (required)
  type: string
```

**Good:**

```text
create_note: "Writes down and saves a customer note in Stockroom, the sales team's
record of customer calls, visits and messages, and returns the note's ID. Use it
when the user describes contact with a customer and wants it noted, saved..."
  customer: 1 to 80 characters (required), "...for example Karachi Foods"
  type: call | visit | message | other (required)
  text: 1 to 2,000 characters (required), "What to remember, including people and dates..."
```

## Why the good one is called correctly more often

Take a sales rep who says: "Note that I called Ali at Karachi Foods, he wants a price list on Friday."

| Part            | Bad                                                                                                                   | Good                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Name**        | `process_data` shares no word with the request, so a client that searches tools by the user's words may never find it | `create_note` contains "note", the word the user said                        |
| **Description** | None, so the model has to guess what the tool does                                                                    | Says what it does, when to use it, and that it can't change an existing note |
| **Schema**      | One text box: the model must guess whether to send a sentence, JSON or only a name                                    | Three named fields with examples, so each fact has a place                   |
| **Bad input**   | Accepts empty data and the type "banana", and answers "ok"                                                            | Refuses both, and says what is allowed                                       |
| **Result**      | "ok", with no ID, so the model can't read or delete the note later                                                    | Returns the ID, customer, type and date                                      |
| **Annotations** | None, so the client must assume the worst and can't tell adding from deleting                                         | Says it writes but doesn't destroy                                           |

I ran both tools with bad input to check that row. The bad tool said "ok" to an empty note. That is worse than an error, because the user is told the note was saved.

The bad tool also saves under a key that `list_notes` doesn't look for, so even a correct call seems to lose the note.

## What this does not prove

This compares the designs. It does not measure how often a model picks each tool. The prompts tried in Claude and ChatGPT at the end of this step test the good tools only.

## What happened in Claude

A good design is not a guarantee either. The first wording failed in two ways:

- **"Write that down for me" went to Claude's own memory**, not to `create_note`. The description now starts with the user's words and says which record the note goes into. After that, `create_note` was picked both times.
- **"What exactly did Sana say about the delivery?" made Claude search past chats**, not call `get_note`. The description now says the tool gives what a customer said. The retest worked, but its prompt also changed, to ask for the visit note, so it doesn't show which change made the difference.

`list_notes` was picked first time. For `delete_note`, Claude found the note, said that deleting is permanent and asked before doing it.

## What happened in ChatGPT

With the final wording, ChatGPT gave the right result for all four prompts: save, list, read and delete. It also added "follow-ups" of its own that are not in the notes, so its answer is not an exact copy of what is stored.
