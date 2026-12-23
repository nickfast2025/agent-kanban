"""Offline task-board and terminal integration; no client or account is needed."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import cli_bridge
import handoff
import linked_tasks
import live_board
import portable
import run_task


def turn(index, **changes):
    return dict(dict(index=index, status="completed", model="demo", effort="medium",
                     input_tokens=80, cached_input_tokens=30, output_tokens=20,
                     total_tokens=100), **changes)


def usage(source="claude"):
    return dict(source=source, rows=[dict(model="demo", inputs=50, output=20)])


class LinkedTasksTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve() / "isolated"
        path = self.root / "handoff.sqlite3"
        self.mock(handoff, "database", return_value=path)
        self.detect = self.mock(cli_bridge, "detect", return_value=dict(
            codex=None, claude="claude.exe", cursor="cursor-agent.exe", gemini=None))
        self.invoke = self.mock(cli_bridge, "invoke", return_value=("demo-answer", usage()))
        self.ask = self.mock("builtins", "input", return_value="RUN")
        args = SimpleNamespace(check=None, thread=None, recent=0, turn_note=None,
                               view="home", workspace=True, live=True, open=False)
        self.session = live_board.Session(path, args)
        self.session.reload()
        self.selection = dict(thread="mock-thread", first=1, last=2)
        self.session.data["reports"]["mock-thread"] = dict(
            turns=3, timeline=[turn(1), turn(2), turn(3, model="alternate")])

    def mock(self, module, name, **options):
        p = patch(module + "." + name, **options) if isinstance(module, str) else patch.object(module, name, **options)
        self.addCleanup(p.stop)
        return p.start()

    def post(self, action, key="", fields=None):
        revision = self.session.data["revision"]
        result = self.session.apply(dict(action=action, revision=revision, key=key, fields=fields))
        self.assertNotEqual(result["revision"], revision)
        return result

    def create(self, source="claude", **changes):
        plan = dict(source=source, title="示例复查", kind="开发", difficulty="normal",
                    scope="列出测试结果", mode="balance")
        plan.update(changes)
        return self.post("new_task", fields=plan)["createdTask"]

    def task(self, key):
        return next(t for t in self.session.data["linked"] if t["id"] == key)

    def run_cli(self, key):
        out = StringIO()
        with redirect_stdout(out):
            run_task.run(self.root, key)
        return out.getvalue()

    def test_confirmed_scope_needs_no_model_mode_or_difficulty(self):
        key = self.create(mode="unspecified", difficulty="unspecified")
        task = self.task(key)
        self.assertIn(task["scope"], task["prompt"])
        self.assertNotIn("模式", task["prompt"])
        self.assertNotIn("交叉核对", task["prompt"])
        self.ask.assert_not_called()
        self.invoke.assert_not_called()
        with self.assertRaises(ValueError):
            self.create(mode="unspecified", difficulty="normal")

    def test_pending_commands_require_live_supported_external_cli(self):
        key = self.create(title="用户输入不进命令行", mode="deep")
        task = self.task(key)
        self.assertIn("深度", task["prompt"])
        self.assertIn(task["scope"], task["prompt"])
        self.assertIn(key, task["command"])
        self.assertNotIn(task["title"], task["command"])
        for source in ("codex", "gemini"):
            other = self.create(source)
            self.assertNotIn("command", self.task(other))
            with self.assertRaises(ValueError):
                self.run_cli(other)
        snapshot = {"warnings": []}
        linked_tasks.populate(self.root, snapshot, False)
        self.assertTrue(all("command" not in t for t in snapshot["linked"]))
        self.ask.assert_not_called()
        self.invoke.assert_not_called()

    def test_task_completion_rating_and_removal_need_no_codex_or_execution(self):
        self.mock(self.session, "reload", side_effect=AssertionError("unnecessary full reload"))
        stale = self.session.data["revision"]
        key = self.create("gemini")
        with self.assertRaises(ValueError):
            self.session.apply(dict(action="delete_task", key=key, revision=stale))
        with self.assertRaises(ValueError):
            self.post("task_rate", key, "ok")
        self.post("task_done", key)
        self.assertEqual(self.task(key)["status"], "unmeasured")
        self.assertIsNone(self.task(key)["output"])
        self.post("task_rate", key, "ok")
        self.assertEqual(self.task(key)["vote"], "ok")
        self.post("task_rate", key, "clear")
        self.assertIsNone(self.task(key)["vote"])
        self.assertEqual(self.post("delete_task", key)["linked"], [])
        self.invoke.assert_not_called()

    def test_codex_uses_only_server_measurements_and_locks_each_turn(self):
        key = self.create("codex")
        self.post("task_codex", key, dict(self.selection, **usage("codex")))
        row, = self.task(key)["rows"]
        self.assertEqual((row["inputs"], row["cached"], row["output"]), (160, 60, 40))
        other = self.create("codex")
        with self.assertRaises(ValueError):
            self.post("task_codex", other, dict(self.selection, first=2, last=3))
        self.assertEqual(self.task(other)["status"], "pending")
        self.post("task_codex", other, dict(self.selection, first=3, last=3))
        self.assertEqual(self.task(other)["rows"][0]["model"], "alternate")
        self.invoke.assert_not_called()

    def test_mixed_models_preserve_individual_rows_and_exclude_baseline(self):
        key = self.create("codex")
        self.post("task_codex", key, dict(self.selection, last=3))
        self.post("task_rate", key, "ok")
        card = self.task(key)
        self.assertEqual({r["model"]: r["output"] for r in card["rows"]}, {"demo": 40, "alternate": 20})
        self.assertIsNone(card["baseline"])
        self.assertIsNone(card["output"])

    def test_codex_invalid_range_gaps_duplicates_or_missing_usage_never_record(self):
        key = self.create("codex")
        for fields in [None, {}, dict(self.selection, thread="unknown"), dict(self.selection, first=True),
                       dict(self.selection, first=0), dict(self.selection, first=3), dict(self.selection, last=4)]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                self.post("task_codex", key, fields)
        report = self.session.data["reports"]["mock-thread"]
        for rows in [[turn(1)], [turn(1), turn(2), turn(2)], [turn(1), turn(2, status="aborted")],
                     [turn(1), turn(2, cached_input_tokens=90)], [turn(1), turn(2, output_tokens=None)]]:
            report["timeline"] = rows
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                self.post("task_codex", key, self.selection)
        report.update(turns=101, timeline=[turn(i) for i in range(1, 102)])
        with self.assertRaises(ValueError):
            self.post("task_codex", key, dict(self.selection, last=101))
        self.assertEqual(self.task(key)["status"], "pending")
        self.post("task_codex", key, dict(self.selection, last=100))
        self.assertEqual(self.task(key)["output"], 2000)

    def test_external_import_cannot_pose_as_codex_or_reserve_turns(self):
        key = self.create("codex")
        external = self.create()
        digest = "a" * 64
        for target, source in [(key, "codex"), (key, "claude"), (external, "codex"), (external, "cursor")]:
            with self.subTest(target=target, source=source), self.assertRaises(ValueError):
                self.post("task_usage", target, dict(usage(source), digest=digest))
        with self.assertRaises(ValueError):
            self.post("task_codex", external, self.selection)
        self.post("task_usage", external, dict(usage(), digest=digest, turn_keys=["b"*64]))
        self.assertEqual(self.task(external)["status"], "recorded")
        self.post("task_codex", key, self.selection)
        with self.assertRaises(ValueError):
            self.post("import", digest, usage())
        self.invoke.assert_not_called()

    def test_cli_cancel_keeps_task_pending(self):
        key = self.create()
        for response in ("", "yes", "run"):
            self.ask.return_value = response
            self.run_cli(key)
        self.post("task_sync")
        self.assertEqual(self.task(key)["status"], "pending")
        self.invoke.assert_not_called()

    def test_cli_explicit_run_writes_only_usage_once(self):
        key = self.create()
        prompt = self.task(key)["prompt"]
        self.invoke.return_value = ("demo-answer\x1b[31m", usage())
        output = self.run_cli(key)
        self.assertIn("demo-answer", output)
        self.assertNotIn("\x1b", output)
        self.post("task_sync")
        self.assertEqual(self.task(key)["output"], 20)
        self.assertNotIn("command", self.task(key))
        self.assertNotIn(b"demo-answer", (self.root / "portable.sqlite3").read_bytes())
        with self.assertRaises(ValueError):
            self.run_cli(key)
        self.invoke.assert_called_once_with("claude", prompt)

    def test_cli_no_usage_is_rateable_but_not_a_zero(self):
        key = self.create("cursor")
        self.invoke.return_value = ("demo-answer", None)
        self.run_cli(key)
        self.post("task_sync")
        self.assertEqual(self.task(key)["status"], "unmeasured")
        self.post("task_rate", key, "less")
        self.assertEqual(self.task(key)["vote"], "less")
        self.assertIsNone(self.task(key)["output"])
        self.assertIsNone(self.task(key)["diff"])

    def test_cli_failure_never_retries(self):
        key = self.create()
        self.invoke.side_effect = ValueError("mock failure")
        with self.assertRaises(ValueError):
            self.run_cli(key)
        self.post("task_sync")
        self.assertEqual(self.task(key)["status"], "failed")
        with self.assertRaises(ValueError):
            self.run_cli(key)
        self.assertEqual(self.invoke.call_count, 1)


if __name__ == "__main__":
    unittest.main()
