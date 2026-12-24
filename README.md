# Agent Kanban

[简体中文](README.zh-CN.md) · English · **v0.13.3**

A local Codex assistant for **conversation timelines** and **model effort suggestions**. Follow one task across chats and see when to raise, lower or keep reasoning effort next time.

**[Download offline demo · English + Chinese](https://github.com/nickfast2025/agent-kanban/releases/download/v0.13.3/Agent-Kanban-0.13.3-Demo.zip)**  ·  **[Download full project · English + Chinese](https://github.com/nickfast2025/agent-kanban/archive/refs/tags/v0.13.3.zip)**

![A Codex board showing whole chats and cross-chat topics with an effort suggestion on each card](docs/board.en.png)

## Try the board

Unzip the demo and open **demo.html** in your browser. All chats, dates, models and token counts are fictional. You can try the controls without installing Codex, signing in or entering an API key. Reload to reset your edits.

**Both downloads include both languages.** The board starts in your browser’s language when supported. Use the globe menu at the top to switch between English and Simplified Chinese. The interface and demo examples change language. Your personal chats stay in their original language.

Pause or skip the 20-second introduction at startup. To watch it again, open **Quick tour → Replay 20-second tour**. On-screen hints explain common actions as you go.

## One chat can cover several topics. One topic can span several chats.

| View | What goes on a card | How to add it |
| --- | --- | --- |
| **Chats** | One complete chat window, including side discussions | Open **Find chats → Chats** and choose **Add chat**. |
| **Topics** | Selected turns about one issue from one or more windows | Choose **Extract topic**, then **Link turns** on the topic card to add work from another chat. |

Try **Chats → Order page and launch checks**. The conversation alternates between a menu search bug and coupon rules. A different chat covers mobile testing.

In **Topics**, find **Menu search** and choose **Timeline & details**. Four turns from two chats show the bug report, the fix, the regression tests and the mobile result. Choose **View source** to check the original exchange. **Edit** changes the summary while keeping the source intact.

![Menu search timeline with linked source turns from two chats and an explanation of the effort suggestion](docs/timeline.en.png)

## How model effort suggestions work

Each card uses local rules to interpret the available model settings, task type, verification results, rework and your feedback. **↑ Raise**, **↓ Lower** and **→ Keep** refer to reasoning effort. You may see **No suggestion** when evidence is incomplete. You control the actual settings in Codex.

On **Menu search**, try **Use less**. The suggestion changes from `high` to `medium` and explains how your feedback affected it. Choose **Undo** to restore the original suggestion. **Just right** and **Use more** let you express a different preference on that card.

Open **Token manager → Model review** to see a total or inspect usage by chat or topic. **By turn** shows individual outcomes. A turn can appear in both a chat and a topic, so adding those views would count it twice. High token usage alone cannot establish the best effort level, actual model routing or savings.

[Try the sample data and check the numbers](examples/README.md) · [Usage and data handling](docs/usage.md)

## Use your own Codex history

Extract the full project. On Windows, the tested platform, you need Python 3.10 or later and a working local `codex` command with accessible history. No plugin installation is required.

- **Start-Local.cmd** opens the board with your local Codex history. If the board is empty, use **Find chats** to add your first card.
- **Start-Board.cmd** opens the fictional demo.

You can also start the live board from the project root.

```sh
python -B plugins/agent-kanban/skills/agent-kanban/scripts/handoff.py panel --recent 100 --workspace --live --open
```

Keep the terminal open. The server listens on loopback and stops after an hour of inactivity. Run the launcher again to get a fresh local URL.

The live board lists up to 100 recent non-archived chats by default. It can read local session files for timelines and usage. Board records and feedback live under `~/.agent-kanban` unless you set `AGENT_KANBAN_HOME`. Suggestions run locally without a model call. Separately confirmed external CLI actions may send data to a provider and incur charges. Keep your board URL, session logs and private screenshots to yourself.

## Feedback and integrations

Use **Feedback** next to **Quick tour** to draft a message. [Request a feature or report a problem](https://github.com/nickfast2025/agent-kanban/issues/new/choose) using fictional examples. We welcome [pull requests](CONTRIBUTING.md).

Codex is the primary integration. If you use **Claude Code, Google Antigravity, Cursor or Gemini CLI**, we’d love to hear which workflows you want to bring to the board. [Check current integration support](docs/usage.md#integrations).

Agent Kanban is an independent community project.
