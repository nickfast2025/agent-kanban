# Contributing to Agent Kanban · 参与合作

[Request a feature, report a problem or propose an integration](https://github.com/nickfast2025/agent-kanban/issues/new/choose). You can also use the **留言合作** button next to **用法演示** to draft feedback. Posting is always manual.

欢迎先说具体场景。比如同一问题分散在三个窗口，哪一步最难找？哪条建议没有解释清楚？有改进想法可以直接开 Issue 或 PR。

## Help connect your coding tool

Claude Code, Google Antigravity, Cursor and Gemini CLI users are especially welcome. Describe the client version, how a user would open the board, and what data the client exposes locally. For a reader, send a tiny synthetic fixture and expected counts. Include a case with missing counters or cached input. [Current integrations](docs/usage.md#integrations)

请用虚构的窗口、标识符、路径、日期和数字重现问题。不要上传真实聊天、终端截图、日志、密钥、本机看板地址或工作目录。区分「已在真实客户端验证」「只测过模拟数据」与「待实现」。

## Run checks

From the project root with Python 3.10+ and a recent Node.js release, run the following commands. Test fixtures use temporary folders.

```sh
python -B -m unittest discover -s tests -p "test_*.py"
node --test tests/kanban.cjs tests/providers.cjs tests/intent.cjs tests/shift-data.cjs tests/lite.cjs
python -B examples/package_demo.py
```

Open `demo.html`. Try both card types, edit a summary, inspect the source, change the effort feedback, and reload. Confirm the demo resets. For a UI change, include a screenshot of the synthetic demo only.

Use a focused PR with a short explanation, the checks you ran and any remaining limitations. Keep new integrations optional. Do not silently send user data, install software or change the selected model.
