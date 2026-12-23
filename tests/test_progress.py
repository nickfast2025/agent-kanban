"""Synthetic conversation identifiers with isolated storage. No Codex calls."""
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid

SCRIPTS = Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"
sys.path.insert(0, str(SCRIPTS))
import progress


class ConversationProgress(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve() / "工作 进度"
        env = patch.object(os, "environ", dict(os.environ, AGENT_KANBAN_HOME=str(self.home)))
        env.start()
        self.addCleanup(env.stop)
        self.key = str(uuid.uuid4())

    def run_cli(self, *args, ok=True):
        out = subprocess.run([sys.executable, "-B", SCRIPTS / "progress.py", *args],
                             cwd=self.home.parent, env=os.environ, encoding="utf-8", capture_output=True, timeout=10)
        self.assertEqual(out.returncode == 0, ok, out.stderr)
        return json.loads(out.stdout if ok else out.stderr)

    def test_empty_read_never_creates_storage(self):
        self.assertEqual(progress.notes(), {})
        self.assertEqual(self.run_cli("list"), {})
        self.assertFalse(self.home.exists())

    def test_cli_set_and_read_without_checkpoint(self):
        info = self.run_cli("set", self.key, "--note", "等我确认再提交", "--state", "waiting")
        self.assertEqual(info, self.run_cli("list"))
        self.assertEqual(info, progress.notes())
        self.assertEqual(set(info[self.key]), {"note", "state", "saved"})
        self.assertEqual(info[self.key]["note"], "等我确认再提交")
        self.assertEqual(info[self.key]["state"], "waiting")
        self.assertEqual(datetime.fromisoformat(info[self.key]["saved"]).utcoffset(), timedelta(0))
        self.assertEqual([p.name for p in self.home.iterdir()], ["progress.sqlite3"])

    def test_updates_only_the_selected_conversation(self):
        other = str(uuid.uuid4())
        progress.set_note(self.key, "改", "active")
        progress.set_note(other, "字" * 200, "waiting")
        progress.set_note(self.key.upper(), "  已完成  ", "done")
        rows = progress.notes()
        self.assertEqual(set(rows), {self.key, other})
        self.assertEqual(rows[self.key]["note"], "已完成")
        self.assertEqual(rows[self.key]["state"], "done")
        self.assertEqual(rows[other]["note"], "字" * 200)
        self.assertEqual(rows[other]["state"], "waiting")

    def test_validate_before_writing(self):
        for key in (None, 123, self.key.replace("-", ""), "{" + self.key + "}", self.key + "\n", "not-id"):
            with self.assertRaises(ValueError):
                progress.set_note(key, "备注", "active")
        for note in (None, "  ", "", "\nfoo", "foo\r\nbar", "foo\u2028bar", "bar\x00", "字" * 201):
            with self.assertRaises(ValueError):
                progress.set_note(self.key, note, "active")
        with self.assertRaises(ValueError):
            progress.set_note(self.key, "备注", "bad")
        self.assertIn("error", self.run_cli("set", self.key, "--note", "多\n行", "--state", "active", ok=False))
        self.assertFalse(self.home.exists())


if __name__ == "__main__":
    unittest.main()
