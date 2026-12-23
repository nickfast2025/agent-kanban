"""Exercise hook commands with a scratch plugin, project and checkpoint store."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(os.environ.get("HANDOFF_TEST_SCRIPT") or
              Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts/handoff.py")
PLUGIN = SCRIPT.resolve().parents[3]


class AutoObservations(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.work = self.base / "工作 目录"
        self.work.mkdir()
        self.file = self.work / "结果.txt"
        self.file.write_text("initial", encoding="utf-8")
        self.store = self.base / "存档"
        self.env = dict(os.environ, AGENT_KANBAN_HOME=str(self.store), PYTHONUTF8="1")
        self.stop = {"hook_event_name": "Stop", "cwd": str(self.work),
                     "last_assistant_message": "DO_NOT_PERSIST_TEXT",
                     "transcript_path": "DO_NOT_PERSIST_PATH", "turn_id": "DO_NOT_PERSIST_TURN"}

    def cmd(self, *args, ok=True, cwd=None, event=None, manual=False):
        script = SCRIPT if manual else SCRIPT.with_name("autosave.py")
        stdin = json.dumps(event) if isinstance(event, dict) else event
        response = subprocess.run([sys.executable, "-B", script, *args], input=stdin,
                                  cwd=cwd or self.work, env=self.env, capture_output=True,
                                  encoding="utf-8", timeout=20)
        self.assertEqual(response.returncode, 0 if ok else 1, response.stderr + response.stdout)
        return json.loads(response.stdout)

    def save(self, key="task", state="waiting", watch="结果.txt"):
        return self.cmd("save", key, "--project", str(self.work), "--task", "练习",
                        "--done", "完成第一步", "--checks", "验证中", "--next", "核对",
                        "--hold", "等我拍板", "--watch", watch, "--state", state, manual=True)

    def test_no_store_and_no_opt_in_are_read_only(self):
        self.assertEqual(self.cmd("status"), {"items": []})
        self.assertEqual(self.cmd("hook", event=self.stop), {})
        self.assertFalse(self.store.exists())
        self.save()
        db = self.store / "handoff.sqlite3"
        before = db.read_bytes()
        self.file.write_text("changed")
        self.assertEqual(self.cmd("hook", event=self.stop), {})
        self.assertEqual(self.cmd("status"), {"items": []})
        self.assertEqual(db.read_bytes(), before)

    def test_real_handler_in_path_with_spaces_and_independent_imports(self):
        plugin = self.base / "本地 插件"
        shutil.copytree(PLUGIN, plugin)
        definition = json.loads((plugin / "hooks/hooks.json").read_text(encoding="utf-8"))
        command = definition["hooks"]["Stop"][0]["hooks"][0]
        line = command["commandWindows" if os.name == "nt" else "command"]
        self.save()
        self.cmd("on", "task")
        self.file.write_text("changed")
        (self.work / "handoff.py").write_text("raise RuntimeError('wrong module')", encoding="utf-8")
        env = dict(self.env, PLUGIN_ROOT=str(plugin), PYTHONPATH=str(self.work))
        response = subprocess.run(line, shell=True, cwd=self.work, env=env,
                                  input=json.dumps(self.stop), capture_output=True,
                                  encoding="utf-8", timeout=20)
        self.assertEqual(response.returncode, 0, response.stderr)
        self.assertEqual(json.loads(response.stdout), {})
        self.assertEqual(self.cmd("status", "task")["items"][0]["count"], 1)
        self.assertNotIn(b"DO_NOT_PERSIST", (self.store / "handoff.sqlite3").read_bytes())

    def test_exact_opt_in_cwd_and_event(self):
        self.save()
        self.cmd("on", "task")
        self.file.write_text("changed")
        sub = self.work / "child"
        sub.mkdir()
        for event, cwd in ((dict(self.stop, cwd=str(sub)), sub), (self.stop, sub),
                           (dict(self.stop, cwd=str(sub)), self.work),
                           (dict(self.stop, hook_event_name="PostModelRequest"), self.work),
                           ("bad json", self.work)):
            self.assertEqual(self.cmd("hook", event=event, cwd=cwd), {})
        self.assertEqual(self.cmd("status")["items"][0]["count"], 0)
        self.assertEqual(self.cmd("capture", "task", cwd=sub)["result"], "inactive_or_wrong_directory")
        self.assertEqual(self.cmd("capture", "task")["result"], "saved")

    @unittest.skipUnless(os.name == "nt", "Windows extended-length paths")
    def test_windows_extended_drive_requires_exact_directory(self):
        self.save()
        self.cmd("on", "task")
        self.file.write_text("changed")
        extended = "\\\\?\\" + str(self.work)
        for other in (extended + "\\child", "\\\\.\\" + str(self.work),
                      "\\\\?\\UNC\\host\\share\\work", extended.replace(":\\", ":", 1)):
            self.cmd("hook", event=dict(self.stop, cwd=other))
        self.assertEqual(self.cmd("status", "task")["items"][0]["count"], 0)
        self.cmd("hook", event=dict(self.stop, cwd=extended))
        self.assertEqual(self.cmd("status", "task")["items"][0]["count"], 1)

    @unittest.skipUnless(os.name == "nt", "Windows extended-length paths")
    def test_extended_manual_path_matches_normal_working_directory(self):
        self.cmd("save", "extended", "--project", "\\\\?\\" + str(self.work),
                 "--task", "test", "--done", "first", "--checks", "ok",
                 "--next", "second", "--hold", "wait", "--watch", self.file.name, manual=True)
        self.cmd("on", "extended")
        self.save()
        self.cmd("on", "task", ok=False)
        self.file.write_text("changed")
        self.cmd("hook", event=self.stop)
        self.assertEqual(self.cmd("status", "extended")["items"][0]["count"], 1)

    def test_changes_only_manual_history_and_authorization_unchanged(self):
        self.save()
        self.cmd("on", "task")
        self.assertEqual(self.cmd("capture", "task")["result"], "unchanged")
        self.file.write_text("second")
        self.cmd("hook", event=self.stop)
        self.cmd("hook", event=self.stop)
        observation = self.cmd("inspect", "task")["items"][0]
        self.assertEqual(observation["verification"]["result"], "matched_checked_items")
        baseline = self.cmd("resume", "task", manual=True)
        self.assertEqual(baseline["verification"]["result"], "changed")
        self.assertEqual(baseline["checkpoint"]["hold"], "等我拍板")
        self.assertEqual(baseline["checkpoint"]["revision"], 1)
        self.assertEqual(baseline["checkpoint"]["state"], "waiting")
        self.file.write_text("third")
        self.assertEqual(self.cmd("inspect", "task")["items"][0]["verification"]["result"], "changed")
        self.cmd("hook", event=self.stop)
        rows = self.cmd("history", "task")["items"]
        status = self.cmd("off", "task")["items"][0]
        self.assertEqual(len(rows), 2)
        self.assertEqual(status["count"], 2)
        self.assertEqual(status["last_saved"], rows[0]["saved"])
        self.assertFalse(status["enabled"])
        self.file.write_text("fourth")
        self.cmd("hook", event=self.stop)
        self.assertEqual(self.cmd("history", "task")["items"], rows)

    def test_stale_manual_revision_disarms_and_blocks_automatic_rebinding(self):
        self.save()
        self.cmd("on", "task")
        self.file.write_text("second")
        self.cmd("hook", event=self.stop)
        self.save()
        self.file.write_text("third")
        self.cmd("hook", event=self.stop)
        state = self.cmd("status", "task")["items"][0]
        self.assertEqual((state["enabled"], state["count"], state["revision"], state["current_revision"]),
                         (False, 1, 1, 2))
        self.assertEqual(self.cmd("inspect", "task")["items"][0]["verification"]["result"], "stale")
        self.cmd("on", "task")
        self.assertEqual(self.cmd("capture", "task")["revision"], 2)
        self.assertEqual(self.cmd("status", "task")["items"][0]["count"], 2)

    def test_single_task_per_directory_and_completed_task_is_ignored(self):
        self.save()
        self.save("other")
        self.save("complete", "done")
        self.cmd("on", "complete", ok=False)
        self.cmd("on", "task")
        self.cmd("on", "other", ok=False)
        self.cmd("off", "task")
        self.cmd("on", "other")
        self.file.write_text("changed")
        self.cmd("hook", event=self.stop)
        self.assertEqual(self.cmd("status", "other")["items"][0]["count"], 1)
        self.assertEqual(self.cmd("status", "task")["items"][0]["count"], 0)

    def test_off_during_snapshot_cancels_pending_write(self):
        self.save()
        self.cmd("on", "task")
        self.file.write_text("changed")
        before = self.cmd("status", "task")["items"][0]["count"]
        code = """
import sys
sys.path.insert(0, sys.argv[1])
import autosave, handoff
original = handoff.snapshot
def snapshot(*args):
    result = original(*args)
    autosave.toggle("task", False)
    return result
handoff.snapshot = snapshot
print(autosave.capture("task")["result"])
"""
        out = subprocess.check_output([sys.executable, "-I", "-B", "-c", code, str(SCRIPT.parent)],
                                      cwd=self.work, env=self.env, encoding="utf-8", timeout=15)
        self.assertEqual(out.strip(), "stale")
        self.assertEqual(self.cmd("status", "task")["items"][0]["count"], before)


if __name__ == "__main__":
    unittest.main()
