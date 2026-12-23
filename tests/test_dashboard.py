from pathlib import Path
from tempfile import TemporaryDirectory
import base64
import hashlib
import importlib
import json
import os
import re
import subprocess
import sys
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"
sys.path.insert(0, str(SCRIPTS))
dashboard = importlib.import_module("dashboard")
progress = importlib.import_module("progress")


class PanelTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.project = self.home / "work dir"
        self.project.mkdir()
        self.store = self.home / "data"
        self.db = self.store / "handoff.sqlite3"
        # Resetting the real environment can lose empty Git settings on Windows.
        env = patch.object(os, "environ", dict(os.environ, AGENT_KANBAN_HOME=str(self.store)))
        env.start()
        self.addCleanup(env.stop)

    def invoke(self, *args):
        result = subprocess.run([sys.executable, "-B", SCRIPTS / "handoff.py", *args],
                                env=os.environ, text=True, capture_output=True, encoding="utf-8", timeout=20)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        return json.loads(result.stdout)

    @staticmethod
    def decode(text):
        return json.loads(base64.b64decode(re.search(r"atob\('([A-Za-z0-9+/=]+)'\)", text)[1]))

    def test_empty_and_no_overwrite(self):
        payload = self.invoke("panel")
        file = Path(payload["file"])
        self.assertFalse(self.db.exists())
        self.assertEqual(self.decode(file.read_text(encoding="utf-8"))["items"], [])
        file.write_text("other", encoding="utf-8")
        with self.assertRaises(ValueError):
            dashboard.publish(file, "overwrite")
        self.assertEqual(file.read_text(), "other")

    def test_snapshot_integrity_and_escaping(self):
        example = "abc</script><strong>测试</strong>"
        thread = "00000000-0000-4000-8000-000000000123"
        for i in range(2):
            self.invoke("save", "my-id", "--project", str(self.project), "--task", example, "--watch",
                        "local.txt", "--done", str(i), "--next", "n", "--hold", "wait", "--checks", "test",
                        "--thread", thread)
        (self.project / "local.txt").write_text("changed")
        digest = hashlib.sha256(self.db.read_bytes()).hexdigest()
        output = self.invoke("panel", "--inline", str(self.home), "--check", "my-id", "--view", "models")
        text = Path(output["inline"]).read_text(encoding="utf8")
        self.assertNotIn(example, text)
        self.assertNotIn("codex://", text)
        data = self.decode(text)
        self.assertEqual(data["items"][0]["task"], example)
        self.assertEqual(data["items"][0]["verification"]["result"], "changed")
        self.assertEqual(data["items"][0]["thread"], thread)
        self.assertEqual([x["revision"] for x in data["history"]], [2, 1])
        self.assertEqual(data["view"], "models")
        self.assertEqual(digest, hashlib.sha256(self.db.read_bytes()).hexdigest())

    def test_turn_note_is_display_only(self):
        thread = {"timeline": [{"index": 1, "status": "completed"}, {"index": 2}]}
        note = "备份核验 </script> 测试"
        dashboard.annotate_turns(thread, [("1", note)])
        self.assertEqual(thread["timeline"], [{"index": 1, "status": "completed", "note": note}, {"index": 2}])
        self.assertNotIn(note, dashboard.render({"thread": thread}, True))
        for invalid in ["1", "3"]:
            with self.assertRaises(ValueError):
                dashboard.annotate_turns(thread, [(invalid, "重复或不存在")])
        with self.assertRaises(ValueError):
            dashboard.annotate_turns(None, [("1", "缺少对话")])

    def test_progress_is_linked_by_id(self):
        uid = "00000000-0000-4000-8000-000000000001"
        progress.set_note(uid, "等待复核", "waiting")
        with patch("recent.list_chats", return_value=[{"id": uid}, {"id": uid[:-1] + "2"}]):
            rows = dashboard.collect(self.db, recent_count=2)["recent"]
        self.assertEqual(rows[0]["progress"]["note"], "等待复核")
        self.assertNotIn("progress", rows[1])

    def test_no_attribution_for_unknown_or_mixed_models(self):
        run = dict(kind="PR", difficulty="simple", models=[{"model":"A"}], outcome="passed",
                   attempts=2, total_tokens=80)
        many = [run, dict(run,total_tokens=20), dict(run,outcome="partial"), dict(run,outcome="failed"),
                dict(run,total_tokens=None), dict(run,models=[{"model":"A"},{"model":"B"}]),
                dict(run,models=[{"model":None}]),dict(run,outcome=None)]
        rows = dashboard.by_cohort(many)
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]["count"],rows[0]["passed"],rows[0]["measured"],rows[0]["median"]),
                         (5, 3, 2, 50))
