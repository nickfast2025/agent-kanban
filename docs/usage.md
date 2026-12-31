# Using Agent Kanban locally · 使用说明

[English overview](../README.md) · [中文说明](../README.zh-CN.md) · [Demo walkthrough](../examples/README.md)

## Language and tour · 语言与导览

Both downloads include English and Simplified Chinese. Use the globe menu to switch without reopening the board. The live board remembers your language under its local data directory. The standalone demo keeps the language in the page URL until you close it. Your own chats, manual notes, model identifiers and external tool output stay in their source language.

首次打开默认显示普通版。点「新建主题」勾选不同窗口的相关轮次，确认后一起保存。本机版记住界面版本和语言。切到专业版后可以从「用法演示」播放 20 秒导览。离线演示重新加载会还原示例。

## Where do I start? · 第一次打开看板

Lite opens first. Choose **New topic**, preview the chats you want and confirm selected turns together. Switch to Pro for the steps below.

On the local board, selected prompt excerpts appear after linking. Use **Hide prompts** to collapse them or **Show prompts** to read them again from local chats.

本机普通版在添加后展示选中提问的节选，点「收起提问」可以隐藏。刷新后可点「显示提问」重新读取关联窗口。关联记录只保存引用，不保存提问正文。

A fresh board can be empty even when the chat index contains conversations. Open **找对话** and choose an entire chat or select a range to create a topic. Add another range to the same topic from the other chat. Linking a topic is a manual decision. Local rules suggest labels and summaries, which can be incomplete. Verify the source before relying on a summary.

专业版第一次打开没有卡片很正常。先到「找对话」按窗口查找，再决定整条加入，还是提取其中一个话题。主题有多条来源时，可以逐步查看原文。「微调」只改看板里的摘要。原文件已移走或无法读取时，部分原文和数字可能缺失。

## How do I evaluate a recommendation? · 换挡依据

In Lite, rate the setting you actually tried. Your latest rating is saved per topic until you undo it. The board leaves your actual settings unchanged.

普通版选择试过的推理强度，再给出评价。每个主题只保留最近一次手动评价，撤销会清除它，不会改写真实配置。

In Pro, a chat card uses the latest completed configuration it can identify. Topic feedback is scoped to the linked work and configuration. The board uses local rules, such as a confirmed reasoning error after rework or an uncomplicated status check, to suggest effort. Mixed configurations, missing evidence and unresolved blockers can prevent a recommendation. Recording first-pass success, rework or an unresolved result helps distinguish a reasoning problem from a missing dependency.

专业版在「逐轮记录」标记一次搞定、返工后完成或未解决。缺权限、缺数据或环境故障时，先解决阻碍。卡片上的「再省一点」「刚刚好」「多用一点」表达你希望下次怎样调整。看板只给建议，不修改 Codex 配置。

## Why are the totals different? · 用量口径

- **总量** uses one reading per recent chat. It prefers a complete local counter and can fall back to a single indexed total. Index-only entries have no reliable input/output split. Missing usage is not evidence of zero consumption.
- **按对话** follows whole windows. **按主题** covers linked turns with readable counters. Two views can include the same turn. Never add them together.
- **用量监控** covers a selected time window. It can separate Codex main and subagent activity. Extra tools appear only when supported readings exist for that interval.
- **含缓存** means uncached input + cached input + output. Reasoning already included in output must not be added again. The figure is a count of tokens and does not encode price or account quota.

例如未缓存输入 800、缓存输入 3,000、输出 200，含缓存总量是 4,000 个 Token，扣除缓存后的两项合计是 1,000 个。仅有索引总数的对话可以计入总量，不能拆分到每一轮。看板默认只取最近列表，不能代表完整账单。

## Integrations

| Tool | Current support | Useful contributions |
| --- | --- | --- |
| Codex | Primary local chat index, turn analysis, topic timeline and effort feedback | Test another OS or CLI version |
| Claude Code | Supported usage JSON and optional CLI workflows. Local monitoring currently expects the supported profile layout. | Detect more local profile layouts and test with synthetic sessions |
| Gemini CLI and Cursor CLI | Copy a prompt or import supported usage JSON in the multi-tool view | Provide versioned synthetic exports and error cases |
| Google Antigravity | No dedicated reader yet | Propose a local export workflow and a minimal fixture |

A detected executable does not verify login. Other tools do not have full Codex history support. Never submit an actual session log, access key, private repository URL or personal identifier.

Codex 是当前主要接入。其他工具的导入能力取决于格式。可选的 Claude Code 与 DeepSeek 适配需要用户自己准备兼容环境，项目不附带客户端、账号或密钥。普通看板使用无需运行外部测试。主动在终端确认可能产生费用，涉及项目内容时请先检查发送范围。

## Local data and startup

- To see only the fictional board, open the standalone demo. It has no live connection. Refreshing resets changes.
- The live command starts a temporary loopback server. Keep its URL private. Closing the terminal or reaching the idle limit ends the session. Start again for a fresh link.
- The live board can query the local Codex app server, session files and usage index. It stores local records separately under `~/.agent-kanban`. Use `AGENT_KANBAN_HOME` for a different board directory. This does not change the Codex history location.
- The optional plugin includes handlers for prompt clarification and checkpointing. The standalone launchers do not install these hooks. Leave the plugin uninstalled if you only want the board.
- For local project detection, `AGENT_KANBAN_PROJECTS` accepts comma-separated names. Keep these in your local environment.
- If the chat list is empty, check that `codex` is available on PATH and the current account has accessible local sessions. If the client format changes, a reader may report partial data.
