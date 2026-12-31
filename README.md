# Agent Kanban

[简体中文](README.zh-CN.md) · English · **v0.15.0** · [MIT License](LICENSE)

**Three Codex chats for one trip to Chengdu. What time was hotel check-in?**

Open **Chengdu trip** in Agent Kanban and select **Chat C · Hotel**. The original reply says “Check-in starts at 2 PM. You can leave your bags at the hotel if you arrive early.” Your flight and panda visit are on the same timeline.

[Try Lite](https://nickfast2025.github.io/agent-kanban/?lang=en&mode=lite) · [Try Pro](https://nickfast2025.github.io/agent-kanban/?lang=en&mode=pro) · [Download the project](https://github.com/nickfast2025/agent-kanban/archive/refs/heads/main.zip)

![Chengdu trip in Lite. Read the hotel reply, link a question about bags after checkout, rate an effort setting and check token usage](docs/trip.en.gif)

## Try Lite with a trip to Chengdu

Unzip the project and open **demo.html**. The demo needs no installation, login or API key. It uses fictional chats and cannot read your local history. Select **Reset demo** to start over.

1. **My topics** — Select the three cards to see the original replies about the 09:30 flight, pandas on day two and 2 PM check-in. Choose **Link more turns**, check only the question about bags after checkout, then choose **Link selected turns**. The timeline grows from three turns to four. The unrelated expense question stays in its own chat.
2. **Effort advice** — Try **Plan with constraints** to coordinate flights, check-in and the panda visit. Choose **Make a list** for a simple checklist. Set the reasoning effort in Codex yourself. Then choose the level you tried and rate the result. Your rating informs the next suggestion for this topic. You can undo it.
3. **Token usage** — Tokens measure how much content the AI processes. The three chats total **25,100** tokens. Linking the luggage question changes the trip from **23,010** to **24,400** tokens. The overall total stays put. Each turn counts once per topic. Topics can overlap.

To start from scratch, choose **New topic** and type “Chengdu itinerary”. The board suggests matches using titles, loaded turns and keywords. Pick turns from several chats and confirm them together.

## One installation, two views

Lite opens first. Switch to Pro at the top. Both support English and Simplified Chinese. The local board remembers your choice and shares topics and source chats between views. The demo uses a separate fictional dataset for each view.

| Lite | Pro |
| --- | --- |
| Follow a Chengdu trip across three chats | Follow a fix through testing and rework |
| Choose effort for the next task and rate the result | Investigate outcomes and model or effort changes |
| See overall, per-chat and per-topic totals | Inspect individual turns, cache usage and shift history |

## Pro developer examples

Switch to **Pro** and choose **Quick tour → Replay 20-second tour** to explore the original board.

![Pro chat and topic cards with effort suggestions](docs/board.en.png)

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

In a terminal, run `codex --version`. If it prints a version, open **Start-Local.cmd** and select **New topic**. Enter a name, click **Preview** to load a chat locally, check the turns you need and select **Link selected turns**. In Pro, start with **Find chats**.

The board starts the Codex App Server (`codex app-server --stdio`) for you. It lists chats with `thread/list` and uses `thread/read` to locate the selected chat’s local history. The board suggests reasoning effort levels without changing your Codex settings.

**Start-Board.cmd** opens the same demo offline. You can also open **demo.html** directly.

You can also start the live board from the project root.

```sh
python -B plugins/agent-kanban/skills/agent-kanban/scripts/handoff.py panel --recent 100 --workspace --live --open
```

Keep the terminal open. The server listens on loopback and stops after an hour of inactivity. Run the launcher again to get a fresh local URL.

The live board lists up to 100 recent non-archived chats by default. It can read local session files for timelines and usage. Board records and feedback live under `~/.agent-kanban` unless you set `AGENT_KANBAN_HOME`. Suggestions run locally without a model call. Separately confirmed external CLI actions may send data to a provider and incur charges. Keep your board URL, session logs and private screenshots to yourself.

## Feedback and integrations

In Pro, use **Feedback** next to **Quick tour** to draft a message. [Request a feature or report a problem](https://github.com/nickfast2025/agent-kanban/issues/new/choose) using fictional examples. We welcome [pull requests](CONTRIBUTING.md).

Codex is the primary integration. If you use **Claude Code, Google Antigravity, Cursor or Gemini CLI**, we’d love to hear which workflows you want to bring to the board. [Check current integration support](docs/usage.md#integrations).

Agent Kanban is an independent community project.
