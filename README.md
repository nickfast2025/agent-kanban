# Agent Kanban

[简体中文](README.zh-CN.md) · English · **v0.14.0** · [MIT License](LICENSE)

You fixed a search bug in one Codex chat and tested it on mobile in another. A week later, what passed? And do you still need `high` reasoning effort just to recheck it?

Agent Kanban is a local board for Codex.

- **Choose reasoning effort for the next task.** The board uses the task type, verification results, rework and your feedback to explain when to raise, lower or keep the current effort level. You choose the setting in Codex.
- **Follow one topic across chats.** Pick the relevant turns from different chats and put them on one topic card. Follow the bug report, fix and test results in order, and open the original exchange at any step.

**Shift history** shows when your configured model or reasoning effort changed and how many tokens each stage used.

**[Try the live demo](https://nickfast2025.github.io/agent-kanban/?lang=en)**  ·  **[Download the full project from main · English + Chinese](https://github.com/nickfast2025/agent-kanban/archive/refs/heads/main.zip)**

![A Codex board showing whole chats and cross-chat topics with an effort suggestion on each card](docs/board.en.png)

## Try the board

Open the demo in your browser. No installation, account or API key is needed. The demo uses fictional chats, dates, models and token counts. It cannot read your local Codex history. Reload the page to reset your edits.

**The demo and the full project support English and Simplified Chinese.** Use the globe menu at the top to switch languages. The interface and examples change together. Your own chats stay in their original language.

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

## Shift history

[Explore the chart with sample data](https://nickfast2025.github.io/agent-kanban/?lang=en#shifts) · Four turns across two chats show a change in effort followed by a change in model.

![Gallery load time across two sample chats. Four turns form three stages using 68,170 tokens including cached input.](docs/shifts.en.png)

Open **Token manager → Model review**. The chart in **Total** covers loaded turn reports. The total can also include chats with only an index count. Choose **By chat** to follow one window or **By topic** to follow selected turns across windows. Click a point to see the task and turn. **By turn** shows individual outcomes.

Consecutive turns with the same model and effort form a stage. Stage totals include cached input by default. Exclude it to see uncached input plus output. A turn can appear in both a chat and a topic, so adding those views would count it twice.

You can mark a change as **quota**, **task difficulty** or **other**. The local board saves the reason on the first turn of the new stage. This note never affects suggestions or switches your model. The chart shows recorded settings. It cannot confirm backend routing or savings.

[Try the sample data and check the numbers](examples/README.md) · [Usage and data handling](docs/usage.md)

## Use your own Codex history

Extract the full project. On Windows, the tested platform, you need Python 3.10 or later and a working local `codex` command with accessible history. No plugin installation is required.

### Codex CLI integration

In a terminal, run `codex --version`. If it prints a version, open **Start-Local.cmd** and use **Find chats** to check that your recent conversations appear. From there, add a chat to create your first card.

The board starts the Codex App Server (`codex app-server --stdio`) for you. It lists chats with `thread/list` and uses `thread/read` to locate the selected chat’s local history. The board suggests reasoning effort levels without changing your Codex settings.

**Start-Board.cmd** opens the same demo offline. You can also open **demo.html** directly.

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
