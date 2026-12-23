"""No network calls or real profile. Exercise the optional hook and weekly plans."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

PLUGIN = Path(__file__).resolve().parents[1] / "plugins/agent-kanban"
sys.path.insert(0, str(PLUGIN / "skills/agent-kanban/scripts"))
import linked_tasks
import portable
import task_intent
import token_hub


class IntentTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.kind = "周报整理"

    def add_weekly(self):
        token_hub.change(self.root, {}, "add_kind", self.kind, {})
        token_hub.change(self.root, {}, "strategy", self.kind,
                         dict(model="lite", effort="medium", mode="save"))

    def hook(self, enabled, text, event="UserPromptSubmit"):
        config = json.loads((PLUGIN / "hooks/hooks.json").read_text(encoding="utf-8"))
        hook = config["hooks"]["UserPromptSubmit"][0]["hooks"][0]
        self.assertFalse(hook.get("async"))
        env = dict(os.environ, PLUGIN_ROOT=str(PLUGIN), AGENT_KANBAN_HOME=str(self.root),
                   AGENT_KANBAN_CHAT_HINTS=enabled)
        cmd = hook["commandWindows" if os.name == "nt" else "command"]
        result = subprocess.run(cmd, shell=True, cwd=self.root, env=env, capture_output=True,
                                input=json.dumps(dict(hook_event_name=event, prompt=text),
                                                 ensure_ascii=False).encode(), check=True, timeout=10)
        self.assertFalse(result.stderr)
        return json.loads(result.stdout)

    def test_chat_is_opt_in_and_requires_a_saved_type(self):
        self.assertEqual(self.hook("1", "周报弄一下"), {})
        self.add_weekly()
        self.assertEqual(self.hook("", "周报弄一下"), {})
        self.assertEqual(self.hook("1", "周报弄一下", "Stop"), {})
        self.assertEqual(self.hook("1", "别写周报"), {})

    def test_hook_uses_only_allowed_preference_fields_and_never_saves_prompt(self):
        self.add_weekly()
        before = {p.name: p.read_bytes() for p in self.root.iterdir()}
        answer = self.hook("1", "周报弄一下，PRIVATE_BODY")["hookSpecificOutput"]
        self.assertEqual(answer["hookEventName"], "UserPromptSubmit")
        context = answer["additionalContext"]
        for expected in ("周报整理", "下周计划", "等用户回复"):
            self.assertIn(expected, context)
        for option in ("节省","Demo Lite","medium","均衡","沿用"):
            self.assertNotIn(option,context)
        self.assertNotIn("PRIVATE_BODY", context)
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.root.iterdir()})

    def test_chat_skips_mixed_negative_and_already_confirmed(self):
        prefs = {self.kind: {}, "周报归档": {}}
        for text in ("周报和备份", "周报不用了", "周报归档", "确认采用", "已确认任务「周报整理」",
                     "如果我说周报弄一下", "为什么这周报错了", "如何写周报", "帮我写周报\n资料如下", "周报"*61):
            self.assertEqual(task_intent.chat_hint(text, prefs, None), {}, text)

    def test_real_weekly_plan_is_a_draft_and_does_not_change_preferences(self):
        self.add_weekly()
        fields = dict(kind=self.kind, title="周报弄一下", mode="deep", source="codex",
                      difficulty="normal", scope="按项目汇总进展")
        portable.change(self.root, "new_task", "", fields)
        plan = portable.list_tasks(self.root)[0]
        prompt = linked_tasks.instruction(plan)
        for expected in ("交叉核对", "周报草稿", "按项目汇总进展", "不要修改文件或对外发送"):
            self.assertIn(expected, prompt)
        self.assertEqual(token_hub.preferences(self.root)[2][self.kind], "save")
        self.assertEqual(task_intent.chat_hint(prompt, token_hub.strategies(self.root), None), {})
        self.assertIn("只读复查", linked_tasks.instruction(dict(plan, kind="PR刷新")))
