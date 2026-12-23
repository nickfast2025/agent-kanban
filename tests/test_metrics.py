import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import uuid


SCRIPTS = Path(os.environ.get("HANDOFF_TEST_SCRIPT") or Path(__file__).resolve().parents[1]
               / "plugins/agent-kanban/skills/agent-kanban/scripts/handoff.py").parent


class ModelMetrics(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.project = self.base / "项目 A"
        self.store = self.base / "本地 记录"
        self.project.mkdir()
        self.env = dict(os.environ, AGENT_KANBAN_HOME=str(self.store), PYTHONUTF8="1")
        self.event = dict(hook_event_name="PostModelRequest", cwd=str(self.project), status="completed",
                          model="model-A", session_id="privateSession", turn_id="privateTurn",
                          error="privateError", transcript_path="privatePath", prompt="privatePrompt",
                          token_usage=dict(input_tokens=21, cached_input_tokens=12,
                                           output_tokens=8, reasoning_output_tokens=4))

    def command(self, *args, script="metrics.py", cwd=None, stdin=None, ok=True):
        result = subprocess.run([sys.executable, "-B", SCRIPTS / script, *args], cwd=cwd or self.project,
                                input=stdin, capture_output=True, timeout=10, env=self.env)
        self.assertEqual(result.returncode, 0 if ok else 1, result.stderr or result.stdout)
        if args[0] == "hook":
            self.assertEqual((result.stdout, result.stderr), (b"", b""))
        else:
            return json.loads(result.stdout)

    def checkpoint(self, name="work"):
        self.command("save", name, "--project", str(self.project), "--task", "tasks",
                     "--done", "done", "--checks", "checks", "--next", "next", "--hold", "hold",
                     script="handoff.py")

    def post(self, **changes):
        self.command("hook", stdin=json.dumps({**self.event, **changes}).encode())

    def test_opt_in_only_and_exact_directory(self):
        self.command("hook", stdin=b"not-json")
        self.post()
        self.assertEqual(self.command("report")["items"], [])
        self.assertEqual(self.command("status")["items"], [])
        self.assertFalse(self.store.exists())
        self.checkpoint()
        self.checkpoint("other")
        self.command("on", "missing", ok=False)
        self.command("on", "work")
        self.command("on", "other", ok=False)
        self.command("outcome", "work", "passed", ok=False)
        self.post(cwd=str(self.base))
        self.command("hook", cwd=self.base, stdin=json.dumps(self.event).encode())
        self.command("hook", stdin=b"garbage")
        self.post(hook_event_name="Stop")
        self.post(turn_id="")
        self.post(status="bad")
        self.assertEqual(self.command("report")["runs"], [])
        self.command("off", "work")
        self.post()
        self.assertEqual(self.command("report")["runs"], [])
        self.command("on", "other")
        self.post()
        self.assertEqual(self.command("report")["runs"][0]["id"], "other")

    def test_retries_models_validation_and_redaction(self):
        self.checkpoint()
        options = ["on", "work", "--kind", "文档", "--difficulty", "simple"]
        self.command(*options)
        self.post(status="failed", token_usage=None)
        self.command(*options)
        self.post(model="model-B", agent_id="privateAgent")
        self.post(model="model-B", turn_id="another", token_usage={"total_tokens": 43, "input_tokens": 21})
        first = self.command("report", "work")["items"][0]
        self.assertEqual((first["attempts"], first["turns"], first["completed"], first["failed"]), (3, 2, 2, 1))
        self.assertEqual((first["kind"], first["difficulty"], first["outcome"]), ("文档", "simple", None))
        self.assertEqual((first["total_tokens"], first["usage_samples"], first["known_tokens"]), (None, 2, 72))
        models = {item["model"]: item for item in first["models"]}
        self.assertIsNone(models["model-A"]["total_tokens"])
        self.assertEqual(models["model-B"]["agent_attempts"], 1)
        self.assertEqual(models["model-B"]["total_tokens"], 72)
        self.command("outcome", "work", "partial")
        self.post()
        self.command("on", "work", "--difficulty", "hard")
        self.post(model=None, status="cancelled", token_usage={"total_tokens": -1, "input_tokens": True})
        report = self.command("report")
        self.assertEqual(len(report["runs"]), 2)
        self.assertEqual(report["runs"][1]["outcome"], "partial")
        self.assertEqual(report["runs"][1]["attempts"], 3)
        current = report["items"][0]
        self.assertEqual(current["difficulty"], "hard")
        self.assertIsNone(current["outcome"])
        self.assertIsNone(current["models"][0]["model"])
        self.assertEqual((current["cancelled"], current["total_tokens"]), (1, None))
        self.assertNotIn(b"private", (self.store / "metrics.sqlite3").read_bytes())

    def test_invalidated_mapping_and_directory_reuse(self):
        self.checkpoint()
        self.command("on", "work")
        self.post(token_usage={"total_tokens": 0})
        self.command("on", "work", "--kind", "changed", ok=False)
        with sqlite3.connect(self.store / "handoff.sqlite3") as db:
            db.execute("UPDATE saves SET data=?", (json.dumps({"project": str(self.base)}),))
        db.close()
        self.post()
        row = self.command("report")["items"][0]
        self.assertEqual((row["attempts"], row["total_tokens"]), (1, 0))
        self.command("off", "work")
        self.assertFalse(self.command("status")["items"][0]["enabled"])

    def test_identified_attempts_deduplicate_but_keep_fallback_threads_and_token_breakdown(self):
        self.checkpoint()
        self.command("on", "work")
        # Follows ModelRequestHookInput and TokenUsage in openai/codex, using synthetic values.
        job = dict(thread_id="privateThread", request_id="privateRequest", attempt_number=1,
                   kind="sampling", status="failed", response_id="privateResponse",
                   token_usage=dict(input_tokens=40, cached_input_tokens=12, cache_write_input_tokens=5,
                                    output_tokens=10, reasoning_output_tokens=3, total_tokens=50))
        for _ in range(2):
            self.post(**job)
        self.post(**dict(job, model="model-B", status="completed", attempt_number=2))
        self.post(**dict(job, thread_id="privateSubthread", agent_id="privateAgent",
                         kind="background_compaction", status="completed"))
        row = self.command("report")["items"][0]
        self.assertEqual((row["attempts"], row["turns"], row["retries"]), (3, 2, 1))
        self.assertEqual((row["agent_attempts"], row["compactions"]), (1, 1))
        self.assertEqual((row["failed"], row["completed"], row["outcome"]), (1, 2, None))
        self.assertEqual((row["input_tokens"], row["output_tokens"], row["total_tokens"]), (120, 30, 150))
        self.assertEqual((row["cached_input_tokens"], row["cache_write_input_tokens"],
                          row["reasoning_output_tokens"]), (36, 15, 9))
        self.assertNotIn(b"private", (self.store / "metrics.sqlite3").read_bytes())
        # An older event does not prove a retry count or a cache-write count.
        self.post()
        row = self.command("report")["items"][0]
        self.assertIsNone(row["retries"])
        self.assertIsNone(row["compactions"])
        self.assertIsNone(row["cache_write_input_tokens"])
        self.assertEqual(row["total_tokens"], 179)

    def test_metrics_does_not_grant_or_rewrite_handoff_approval(self):
        self.checkpoint()
        before = (self.store / "handoff.sqlite3").read_bytes()
        self.command("on", "work")
        self.post()
        self.command("outcome", "work", "passed")
        self.assertEqual(before, (self.store / "handoff.sqlite3").read_bytes())
        self.assertEqual(self.command("resume", "work", script="handoff.py")["checkpoint"]["hold"], "hold")

    def test_explicit_thread_across_drive_root_without_scope_leak(self):
        self.checkpoint()
        self.checkpoint("directory")
        thread, other = str(uuid.uuid4()), str(uuid.uuid4())
        self.command("on", "work", "--thread", "not-a-uuid", ok=False)
        self.command("on", "work", "--thread", thread)
        self.command("on", "directory", "--thread", thread.upper(), ok=False)
        self.command("on", "directory")
        self.assertEqual(self.command("status", "work")["items"][0]["scope"], "thread")
        drive = self.base.anchor

        def root_request(**overrides):
            payload = dict(self.event, session_id=thread, cwd=drive)
            payload.update(overrides)
            self.command("hook", cwd=drive, stdin=json.dumps(payload).encode())

        # Only the first two here can be tied to this thread.
        root_request(thread_id=thread, session_id=other)
        root_request(turn_id="next")
        root_request(thread_id=other)
        root_request(session_id=other)
        root_request(agent_id="privateAgent")
        root_request(agent_type="child")
        root_request(thread_id="broken")
        self.post(session_id=thread, thread_id=thread)
        self.post(session_id=thread, agent_id="privateAgent")
        self.post(session_id=thread, thread_id=other)
        self.post(session_id=other, thread_id=other)
        rows = {item["id"]: item for item in self.command("report")["items"]}
        self.assertEqual((rows["work"]["scope"], rows["work"]["attempts"]), ("thread", 3))
        self.assertEqual((rows["directory"]["scope"], rows["directory"]["attempts"]), ("directory", 1))
        self.command("off", "work")
        root_request(thread_id=thread)
        self.assertEqual(self.command("report", "work")["items"][0]["attempts"], 3)
        raw = (self.store / "metrics.sqlite3").read_bytes()
        self.assertNotIn(thread.encode(), raw)
        self.assertNotIn(other.encode(), raw)

    @unittest.skipUnless(os.name == "nt", "Windows Codex path convention")
    def test_extended_local_path(self):
        self.checkpoint()
        self.command("on", "work")
        self.post(cwd="\\\\?\\" + str(self.project))
        self.assertEqual(self.command("report")["items"][0]["attempts"], 1)


if __name__ == "__main__":
    unittest.main()
