# .agents

Project specs and shared memory. OpenCode does **not** read agent definitions
from this directory — the runnable agents live in `.opencode/agents/`.

## Layout

```
.agents/
├─ README.md          # this file
├─ specs/             # feature specs and design notes
└─ memory/            # canonical shared memory (see memory/index.md)
   ├─ index.md        # rules + templates
   ├─ decisions.md    # durable decisions (ADR-lite)
   └─ lessons.md      # corrections → rules
```

## What goes where

- **`.opencode/agents/`** — runnable agent definitions (frontmatter + system
  prompt). Edit these to change behaviour, permissions, or model.
- **`.agents/specs/`** — written specs and feature briefs that span a change.
- **`.agents/memory/`** — decisions and lessons every agent reads at session
  start.

## Related docs

- `AGENTS.md` — project rules, scope, conventions, and the workflow.
- `DESIGN.md` — client design system.
- `PRD.md` — product requirements.
- `Progress.md` — what is built today.
- `tasks/todo.md` — active task checklist (working state, not memory).
