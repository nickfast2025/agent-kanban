# Agent Kanban

**A local Codex assistant for model gear shifting and conversation timelines.** Follow one task across chats, check the original turns, and see whether to raise, lower or keep reasoning effort next time.

[中文说明](README.zh-CN.md) · [Download the offline demo](https://github.com/nickfast2025/agent-kanban/releases/download/v0.13.2/Agent-Kanban-0.13.2-Demo.zip) · [Get the project](https://github.com/nickfast2025/agent-kanban/releases/tag/v0.13.2) · [Feedback and requests](https://github.com/nickfast2025/agent-kanban/issues/new/choose)

**Codex 助手 · 模型换挡建议 × 聊天脉络**

一个窗口聊了好几件事，一件事又散在多个窗口。你可以保留完整对话，也可以把相关轮次串成一条主题时间线。每张卡直接显示下次的推理档位建议。

![A topic timeline showing a search fix and mobile verification across two Codex chats, with feedback on reasoning effort](docs/timeline.png)

## Try it in a minute

Unzip the [demo](https://github.com/nickfast2025/agent-kanban/releases/download/v0.13.2/Agent-Kanban-0.13.2-Demo.zip) and open **demo.html** in a browser. The interface is primarily in Chinese. All six conversations, model names and token counts are fictional. No installation, account or API key is needed.

1. Choose **按主题** (Topics) and open **菜单搜索** (Menu search). Follow a whitespace bug from the first report in one chat to mobile verification in another.
2. Choose **查看原文** (Source) to check the original exchange. **微调** (Edit summary) changes only the timeline.
3. Try **再省一点** (Use less). The card explains why the next recommendation moves from `high` to `medium`. Reload to reset the demo.

## Two ways to track work

| Card | What it contains | When to use it |
| --- | --- | --- |
| Chat · 按对话 | One complete chat window | Resume work where you left off, including side discussions. |
| Topic · 按主题 | Turns you link from one or more chats | Follow one bug, decision or project without unrelated turns. |

From **找对话** (Find chats), pick **整条加入** to keep the whole conversation or **提取主题** to select a range. You decide which topics to join. The original chats stay in place.

![The Codex task board with blue-gray chat cards, green topic cards and suggestions to raise, lower, hold or wait for evidence](docs/board.png)

## What does model gear shifting mean?

Each card gives a **reasoning effort recommendation**. Local rules use the available configuration, task signals, outcomes and feedback. The card can suggest **↑ higher**, **↓ lower**, **→ keep** or **wait for evidence**. It explains how your last feedback affected the recommendation. You control the actual model and effort in Codex.

A large token count alone cannot tell you which setting is best. The board cannot verify hidden model routing, predict savings or guarantee quality. **Token 管家** (Token manager) shows usage by chat, by topic and by turn, including first-pass outcomes where recorded. Topic and chat totals can overlap. Cached input is included in the demo total and broken out separately. These figures do not estimate your bill.

## Run with your own Codex chats

Use the **full project** from [Releases](https://github.com/nickfast2025/agent-kanban/releases/tag/v0.13.2). Extract it first. Windows is the tested platform. The live board requires Python 3.10+ and a working local `codex` command with accessible history. It uses the Python standard library. No Codex plugin installation is required.

- **Start-Board.cmd** opens only the fictional demo.
- **Start-Local.cmd** opens the local board. Or run this from the project root.

```sh
python -B plugins/agent-kanban/skills/agent-kanban/scripts/handoff.py panel --recent 100 --workspace --live --open
```

Keep the terminal open. The server listens on loopback and stops after an hour of inactivity. If a previous URL refuses the connection, run the launcher again and use the new URL.

### What stays local?

The live board queries the local Codex index for up to 100 recent non-archived chats by default. Timeline extraction and usage analysis can read local session files. Board data and feedback are kept under `~/.agent-kanban` unless you set `AGENT_KANBAN_HOME`. The board generates suggestions locally without making a model call. Optional external CLI actions have separate prompts and can share data with a provider or incur charges.

Keep your local URL, board files and chat logs private. Share only the synthetic [example data](examples/README.md). See [data handling and limitations](docs/usage.md).

## Help build the next integration

Codex is the primary integration. We welcome **Claude Code, Google Antigravity, Cursor and Gemini CLI** users who can describe a real workflow, provide a synthetic fixture or help build an adapter. [See current support](docs/usage.md#integrations) · [Request a feature](https://github.com/nickfast2025/agent-kanban/issues/new/choose) · [Contribute a PR](CONTRIBUTING.md)

Agent Kanban is an independent community project.
