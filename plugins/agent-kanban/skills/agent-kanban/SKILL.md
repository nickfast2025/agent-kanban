---
name: agent-kanban
description: Open the offline Agent Kanban demo or the local Codex board to follow a topic across chats, review token usage, and inspect reasoning effort recommendations.
---

# Agent Kanban

For a demo, open the packaged `demo.html` at the repository root if available. Demo examples are fictional. If the user requested a live board, run from this skill directory with Python 3.10 or newer.

```sh
python -B scripts/handoff.py panel --recent 100 --workspace --live --open
```

Keep the local server running while the user works. A new launch creates a new private URL. Never publish that URL or local session data. The board lets the user select a whole chat or manually link relevant turns to a topic. Explain the available evidence and feedback behind an effort suggestion. Do not claim that the model changed, that hidden routing is known, or that the user saved a specific amount.
