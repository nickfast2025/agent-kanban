"""Isolated multi-tool plans, no live clients or saved conversations."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import portable
import token_hub


def usage(output=10, model="sample", source="claude", **extra):
    return dict(source=source, digest=uuid4().hex * 2, rows=[
        dict(model=model, inputs=20, output=output, hidden="unused-body")
    ], **extra)


class Portable(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve() / "示例 任务"
        self.path = self.root / "portable.sqlite3"

    def change(self, action, key, fields=None):
        return portable.change(self.root, action, key, fields)

    def new(self, **changes):
        plan = dict(title="  复查  ", mode="save", source="claude", kind="PR刷新",
                    scope=" 核对状态 ", difficulty="normal", body="unused-body")
        plan.update(changes)
        return self.change("new_task", "", plan)

    def entry(self, key):
        return next(r for r in portable.list_tasks(self.root) if r["id"] == key)

    def accept(self, output, model="sample", vote="ok", **changes):
        key = self.new(**changes)
        self.change("task_usage", key, usage(output, model, changes.get("source", "claude")))
        self.change("task_rate", key, vote)
        return key

    def test_read_only_first_use_and_empty_older_tables(self):
        self.assertEqual(portable.list_tasks(self.root), [])
        self.assertFalse(portable.has_digest(self.root, "0"*64))
        self.assertFalse(self.root.exists())
        self.root.mkdir()
        sqlite3.connect(self.path).close()
        sqlite3.connect(self.root/"tokens.sqlite3").close()
        self.assertEqual(portable.list_tasks(self.root), [])
        self.accept(0)

    def test_plan_validation_and_public_shape(self):
        for changes in (dict(kind=[]), dict(source="other"), dict(mode="other"), dict(difficulty="other"),
                        dict(title="X"*121), dict(scope="X"*65), dict(title=" "), dict(scope="a\nb")):
            with self.subTest(fields=changes), self.assertRaises(ValueError):
                self.new(**changes)
        key = self.new()
        plan = self.entry(key)
        self.assertEqual(set(plan), set("id source title kind scope mode difficulty created "
                                       "status rows vote n baseline diff output".split()))
        self.assertEqual((plan["title"], plan["scope"], plan["status"]), ("复查", "核对状态", "pending"))
        self.assertRegex(key, r"^[a-f0-9]{32}$")
        self.assertNotIn(b"unused-body", self.path.read_bytes())

    def test_manual_usage_is_scoped_projected_and_reversible(self):
        a, b = self.new(), self.new()
        data = usage(output=0, body="unused-body")
        self.change("task_usage", a, data)
        row = self.entry(a)
        self.assertEqual(row["output"], 0)
        self.assertEqual(row["rows"], token_hub.projected(data))
        self.assertNotIn(b"unused-body", self.path.read_bytes())
        self.assertTrue(portable.has_digest(self.root, data["digest"]))
        for action, key, fields in (("task_usage", a, usage()), ("task_usage", b, data),
                                    ("task_rate", b, "ok"), ("task_done", a, None),
                                    ("task_rate", a, "invalid"), ("delete_task", "../file", None)):
            with self.assertRaises(ValueError):
                self.change(action, key, fields)
        self.change("delete_task", a)
        self.assertFalse(portable.has_digest(self.root, data["digest"]))
        self.change("task_usage", b, data)
        self.assertEqual(len(portable.list_tasks(self.root)), 1)

    def test_reject_existing_standalone_file_and_bad_models(self):
        key = self.new()
        imported = usage()
        token_hub.change(self.root, {"board": []}, "import", imported["digest"], imported)
        for fields in (imported, dict(usage(), digest="short"), usage(source="cursor"),
                       usage(output=True), usage(output=None), usage(output=-1),
                       usage(model="sk-example"), usage(model="example@example.invalid"),
                       usage(model="api-key"), usage(model="https://label")):
            with self.assertRaises(ValueError):
                self.change("task_usage", key, fields)
        self.assertEqual(self.entry(key)["status"], "pending")

    def test_codex_turn_overlap_is_atomic_and_reusable_on_delete(self):
        a, b = self.new(source="codex"), self.new(source="codex")
        with self.assertRaises(ValueError):
            portable.claim(self.root, a)
        before = usage(source="codex", turn_keys=["a"*64, "b"*64])
        self.change("task_usage", a, before)
        for keys in ([], ["a"], ["a"*64]*101, ["c"*64, "c"*64], ["c"*64, "b"*64]):
            with self.assertRaises(ValueError):
                self.change("task_usage", b, usage(source="codex", turn_keys=keys))
        self.change("delete_task", a)
        self.change("task_usage", b, usage(source="codex", turn_keys=["c"*64, "b"*64]))
        self.assertNotIn("turn_keys", self.entry(b))

    def test_atomic_claim_once_and_no_overwrite(self):
        key = self.new(source="gemini")
        def start(_):
            try:
                return portable.claim(self.root, key)["status"]
            except ValueError:
                return "refused"
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertCountEqual(pool.map(start, range(2)), ["running", "refused"])
        for action in ("task_done", "delete_task", "task_rate", "task_usage"):
            with self.assertRaises(ValueError):
                self.change(action, key, usage(source="gemini"))
        with self.assertRaises(ValueError):
            portable.finish(self.root, key, usage(source="cursor"))
        portable.finish(self.root, key, usage(source="gemini"))
        self.assertEqual(self.entry(key)["status"], "recorded")
        with self.assertRaises(ValueError):
            portable.finish(self.root, key, None, failed=True)

    def test_unmeasured_review_and_failed_cli_never_relaunch(self):
        for failed in [True, False]:
            key = self.new(source="cursor")
            portable.claim(self.root, key)
            portable.finish(self.root, key, None, failed=failed)
            if failed:
                self.assertEqual(self.entry(key)["status"], "failed")
                with self.assertRaises(ValueError):
                    self.change("task_rate", key, "ok")
                self.change("task_done", key)
            self.assertEqual(self.entry(key)["status"], "unmeasured")
            with self.assertRaises(ValueError):
                portable.claim(self.root, key)
            self.change("task_rate", key, "ok")
            self.assertIsNone(self.entry(key)["baseline"])
            self.change("task_usage", key, usage(source="cursor"))
            self.assertIsNone(self.entry(key)["vote"])

    def test_compare_only_earlier_accepted_tasks_same_model_scope_kind_level_and_tool(self):
        self.accept(500, model=None)
        self.accept(500, model="different")
        self.accept(500, source="cursor")
        self.accept(500, scope="核对其他状态")
        self.accept(500, kind="备份")
        self.accept(500, difficulty="hard")
        self.accept(500, vote="fail")
        self.accept(500, vote="miss")
        self.accept(0)
        self.accept(10, vote="less")
        third = self.accept(11)
        self.assertEqual(self.entry(third)["n"], 2)
        self.assertIsNone(self.entry(third)["baseline"])
        fourth = self.accept(100, mode="deep")
        self.assertEqual(self.entry(fourth)["baseline"], 10)
        fifth = self.accept(6)
        with patch.object(portable, "DISPLAY_LIMIT", 1):
            self.assertEqual(self.entry(fifth)["diff"], 4.5)
        self.change("task_rate", third, "clear")
        self.assertIsNone(self.entry(fourth)["baseline"])
        self.change("task_rate", fifth, "fail")
        self.assertIsNone(self.entry(fifth)["diff"])

    @patch.object(portable, "_now", return_value="2024-01-01T00:00:00.000000+00:00")
    def test_identical_clock_ticks_keep_acceptance_order(self, _clock):
        early = self.new()
        self.change("task_usage", early, usage())
        self.accept(20)
        target = self.new()
        self.change("task_rate", early, "ok")
        self.change("task_usage", target, usage())
        self.change("task_rate", target, "ok")
        self.assertEqual(self.entry(target)["n"], 1)

    def test_late_acceptance_and_unknown_or_mixed_models_are_excluded(self):
        a = self.new()
        self.change("task_usage", a, usage())
        self.accept(20)
        self.accept(30)
        b = self.new()
        self.change("task_rate", a, "ok")
        self.change("task_usage", b, usage())
        self.change("task_rate", b, "ok")
        self.assertEqual(self.entry(b)["n"], 2)
        for model in ("auto", "mixed", "unknown", None):
            key = self.accept(100, model=model)
            self.assertIsNone(self.entry(key)["baseline"])
        key = self.new()
        data = usage()
        data["rows"] += usage(model="other")["rows"]
        self.change("task_usage", key, data)
        self.change("task_rate", key, "less")
        self.assertIsNone(self.entry(key)["baseline"])
        self.assertIsNone(self.entry(key)["output"])
        self.assertEqual(len(self.entry(key)["rows"]), 2)


if __name__ == "__main__":
    unittest.main()
