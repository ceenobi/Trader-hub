# Agent Memory

Shared, durable project memory for every agent and session. This directory is
the **single source of truth** for decisions and lessons; the old
`tasks/lessons.md` has been retired.

## Files

| File | Holds | Written by |
| --- | --- | --- |
| `decisions.md` | Durable product/technical decisions (ADR-lite) | planner, orchestrator after a human decision |
| `lessons.md` | Corrections and rules to avoid repeating mistakes | any agent after a confirmed correction |

Specs and feature notes live in `.agents/specs/`. Active task checklists stay in
`tasks/todo.md`; they are working state, not memory.

## Rules

1. **Read before you act.** At session start, read `index.md`, then skim
   `decisions.md` and `lessons.md`.
2. **Append, don't rewrite.** Add new entries at the top of the relevant
   section. Never delete history without the owner's approval.
3. **Date every entry** (`YYYY-MM-DD`) and give it a short title.
4. **One idea per entry.** If it needs sub-points, use bullets under one heading.
5. **No secrets.** Never record tokens, passwords, connection strings, or keys.
6. **Record the rule, not the story.** Lessons should say what to do next time.
7. **Prune with care.** If an entry becomes obsolete, add a dated note saying so
   instead of deleting it.

## Entry templates

### Decision (`.agents/memory/decisions.md`)

```
## <short title> — YYYY-MM-DD
- **Context:** why this came up
- **Decision:** what we chose
- **Consequences:** trade-offs, follow-ups
```

### Lesson (`.agents/memory/lessons.md`)

```
- **<rule in one sentence>.** <what went wrong, if useful>. <how to prevent it>.
```

## When to write

- A product or architecture choice is confirmed → `decisions.md`.
- The owner corrects a mistake, or a bug reveals a reusable rule → `lessons.md`.
- A decision changes → add a new dated entry that supersedes the old one.
