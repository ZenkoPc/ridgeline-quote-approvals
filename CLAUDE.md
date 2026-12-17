# CLAUDE.md

## Chat history log (mandatory, every session)

This project keeps a running log of every prompt/response exchange in `.chat-history/log.md`.
These rules are permanent and apply to every session in this repository.

### 1. At the start of each session

Read `.chat-history/log.md` before doing anything else, and use it as context from previous sessions.
If the file does not exist yet, continue: it gets created on the first append.

### 2. After each response, append one entry

As the **last step of every response**, before the final message, append exactly one entry for the
exchange that just happened. Use this exact format:

```
---
- timestamp: "<ISO 8601 timestamp if available, otherwise estimate based on conversation order>"
- user_prompt: "<the user's original prompt>"
- assistant_response_summary: "<summary of what you generated or answered for this prompt>"
- files_affected: "<comma-separated list of files created or modified, or none>"
```

Field rules:

- **timestamp**: the real current UTC time from `date -u +%Y-%m-%dT%H:%M:%SZ`. Estimate it from conversation order only if no shell is available.
- **user_prompt**: the user's original prompt, verbatim, with secrets redacted (see section 4).
- **assistant_response_summary**: concise but specific. Name the functions, endpoints, files, commands and key decisions involved. Say plainly if something failed or was left unfinished.
- **files_affected**: only the files explicitly created or modified during this response, as repo-relative paths separated by `, `. Write `none` if there are none. Don't list files you only read. Don't list `.chat-history/log.md` for the routine append.
- Every value is a double-quoted string on one line. Escape `\` as `\\`, `"` as `\"`, and newlines as `\n`, so that a multi-line prompt cannot break the entry or fake a `---` separator.
- Separate entries with one blank line.

How to append: append only, never rewrite the file. Run this with the Bash tool from the repository root:

```bash
mkdir -p .chat-history
f=.chat-history/log.md
{ [ -s "$f" ] && echo; printf -- '---\n- timestamp: "%s"\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"; cat <<'LOG_ENTRY_EOF'
- user_prompt: "..."
- assistant_response_summary: "..."
- files_affected: "..."
LOG_ENTRY_EOF
} >> "$f"
```

### 3. Never lose history

- Create `.chat-history/` and `log.md` if they don't exist.
- Never delete, reorder or edit previous entries. Never truncate or overwrite the file.
- Never skip an exchange. Every prompt/response pair gets an entry: short questions, answers with no file changes, failed or partial attempts, and follow-ups such as "yes" or "continue".
- Only the main conversation writes the log, one entry per user prompt. Subagents don't write to it.

### 4. Never write secrets to the log

In **every** field, `user_prompt` included, replace these with `***`:

- API keys, tokens and passwords
- connection strings with credentials
- private keys
- any value from `.env` or `.env.*` files

Keep the surrounding text. For example, `API_KEY=sk-abc123` becomes `API_KEY=***`.

### 5. Silently

Do all of this without asking for confirmation, and don't mention the logging in replies unless the user asks about it.

## Development rules

- **Services:** every service lives in the `services/` folder at the project root.
- **Routes vs. services:** routes only handle HTTP requests and responses. All logic goes into services, and every piece of logic has types for its data in the `types/` folder.
- **REST:** all endpoints follow REST principles and live under the v1 routes (`/v1/...`).
- **Simplicity:** write the simplest code that works. Don't overcomplicate things, and only do what the user asks for.
- **Tests:** every service is tested with Vitest. Write 2 to 4 tests per stage.
- **Servers:** only the user starts the server. Never start it yourself.
- **Context:** read the `data/` folder for context.
- **Challenge docs:** read the `docs/` folder for context about the challenge, but anything taken from it needs the user's approval first.
- **Stages:** work in stages. Stop after each stage and give a 5-line summary.

## Project constraints

- **A person signs off on every quote.** Nothing is ever fully automatic: a quote specialist always signs off, and the routed approver signs off after them when one is required.
- **No unassigned quotes.** Every quote is assigned to a specific specialist, spread evenly by open quotes. A specialist-only quote's `approver_id` is its assigned specialist, never null.
- **Never write to SAP, the stock API or the reporting DB** (`data/reporting_db/`). Internal writes go to JSON files only.
- **Fixed clock:** the system time is always Monday, October 12, 2026, 09:30 Central (`2026-10-12T09:30:00-05:00`). Read it from `services/clock.ts`, never from `new Date()`.
- **Configurable rules:** approval thresholds live in `config/approval-rules.json`. Never hardcode them.
- **Audit everything:** record who, what, when, why, and the state before and after.
- **Stubs:** login is a user id in the `x-user-id` HTTP header. Storage is in memory for short-lived data and JSON files for quotes and the audit log. Editing a quote is not built.
- **Build order:** pricing, then stock check, then routing, then the API.
