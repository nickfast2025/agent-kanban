import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(os.environ.get("HANDOFF_TEST_SCRIPT") or
              Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts/handoff.py")


class Checkpoints(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.root = self.base / "工作 区"
        self.root.mkdir()
        self.f = self.root / "文件.txt"
        self.f.write_text("one", encoding="utf-8")
        self.store = self.base / "历史 记录"
        self.env = dict(os.environ, AGENT_KANBAN_HOME=str(self.store), PYTHONUTF8="1")

    def run_cli(self, *args, ok=True):
        run = subprocess.run([sys.executable, SCRIPT, *args], env=self.env, cwd=self.base,
                             text=True, encoding="utf-8", capture_output=True, timeout=30)
        self.assertEqual(run.returncode, 0 if ok else 1, (run.stdout, run.stderr))
        return json.loads(run.stdout)

    def save(self, name="sample-学习", folder=None, watch="文件.txt", todo="添加测试", ok=True):
        args = ["save", name, "--project", str(folder or self.root), "--task", "经验迁移",
                "--done", "已复现", "--checks", "尚未回归", "--next", todo,
                "--hold", "等我拍板，暂不推送", "--state", "waiting"]
        if watch:
            args.extend(["--watch", watch])
        return self.run_cli(*args, ok=ok)

    def git(self, *args):
        return subprocess.check_output(["git", "-C", self.root, *args], stderr=subprocess.STDOUT)

    def test_read_only_first_use(self):
        self.assertEqual(self.run_cli("list")["items"], [])
        self.assertFalse(self.store.exists())
        self.run_cli("resume", "unknown", ok=False)

    def test_new_process_preserves_hold_and_revision(self):
        self.save()
        self.save(todo="验证原有基线")
        self.save("another")
        entries = self.run_cli("list")["items"]
        self.assertEqual([row["id"] for row in entries], ["another", "sample-学习"])
        self.assertEqual(self.run_cli("history", "sample-学习")["items"][1]["revision"], 1)
        first = self.run_cli("resume", "sample-学习", "--revision", "1")
        last = self.run_cli("resume", "sample-学习")
        self.assertEqual(first["checkpoint"]["next"], "添加测试")
        self.assertEqual(last["checkpoint"]["next"], "验证原有基线")
        self.assertEqual(last["checkpoint"]["hold"], "等我拍板，暂不推送")
        self.assertEqual(last["checkpoint"]["state"], "waiting")
        self.assertEqual(last["verification"]["result"], "matched_checked_items")
        self.run_cli("resume", "sample-学习", "--revision", "100", ok=False)

    def test_directory_separation(self):
        self.save()
        other = self.base / "another"
        other.mkdir()
        self.save(folder=other, ok=False)
        self.save(watch="../secret.txt", ok=False)
        self.save(folder=self.base, ok=False)
        self.assertEqual(self.run_cli("list")["items"][0]["revision"], 1)

    def test_missing_directory(self):
        self.save()
        self.root.rename(self.base / "renamed")
        self.assertEqual(self.run_cli("resume", "sample-学习")["verification"]["result"], "unavailable")
        self.assertFalse(self.root.exists())

    def test_plain_dir_unverified_without_watches(self):
        self.save(watch=None)
        self.assertEqual(self.run_cli("resume", "sample-学习")["verification"]["result"], "unverified")

    def test_changed_deleted_and_read_only(self):
        self.save()
        self.f.write_text("two", encoding="utf-8")
        self.assertEqual(self.run_cli("resume", "sample-学习")["verification"]["result"], "changed")
        self.assertEqual(self.f.read_text(encoding="utf-8"), "two")
        self.f.unlink()
        self.assertEqual(self.run_cli("resume", "sample-学习")["verification"]["result"], "changed")
        self.assertFalse(self.f.exists())

    def test_git_same_dirty_status_and_switched_branch(self):
        self.git("init", "-b", "main")
        self.git("add", "文件.txt")
        self.git("-c", "user.name=Fixture", "-c", "user.email=tests@example.invalid",
                 "-c", "commit.gpgsign=false", "commit", "-m", "fixture")
        self.f.write_text("two", encoding="utf-8")
        self.save()
        self.f.write_text("six", encoding="utf-8")
        errors = self.run_cli("resume", "sample-学习")["verification"]["changes"]
        self.assertEqual(errors, ["文件变动 文件.txt"])
        self.git("switch", "-c", "different")
        before = self.git("status", "--porcelain")
        errors = self.run_cli("resume", "sample-学习")["verification"]["changes"]
        self.assertTrue(any("different" in err for err in errors))
        self.assertEqual(self.git("status", "--porcelain"), before)
        self.assertEqual(self.git("branch", "--show-current").strip(), b"different")


if __name__ == "__main__":
    unittest.main()
