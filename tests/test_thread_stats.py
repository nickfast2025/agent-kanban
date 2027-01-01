"""Entirely synthetic single-thread fixtures, no interaction with a real Codex session."""
import json
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import thread_stats as stats


class ThreadStats(unittest.TestCase):
    def replies(self, numbers=(1,2), thread=None, models=None):
        self.emit("turn_context",turn_id="abc",model="demo")
        usage=dict(input_tokens=80,cached_input_tokens=55,output_tokens=10,
                   reasoning_output_tokens=2,total_tokens=90)
        for idx,n in enumerate(numbers):
            payload=dict(turn_id="abc",response_id="fake-private-id-"+str(n),
                         thread_id=thread or self.id,usage=usage,
                         turn_token_usage={k:n*v for k,v in usage.items()})
            if models:
                payload["model"]=models[idx]
            with self.file.open("ab") as f:
                f.write(json.dumps(dict(type="token_usage_record",payload=payload)).encode()+b"\n")

    def test_labels_are_deduplicated_and_unverified_names_omitted(self):
        self.replies((1,1,2,3),models=["demo","demo","other","unknown"])
        self.emit("task_complete",turn_id="abc")
        row=stats.summarize(self.id)["timeline"][0]
        self.assertEqual(row.get("usage_models"),{"demo":1,"other":1})
        self.assertEqual(row["requests"],3)

    def test_conflicting_names_are_not_evidence(self):
        self.replies((1,1,2),models=["demo","other","demo"])
        self.emit("task_complete",turn_id="abc")
        self.assertFalse(stats.summarize(self.id)["timeline"][0].get("usage_models"))

    def test_pending_then_complete_counts_unique_requests(self):
        self.replies((1,1,2))
        row=stats.summarize(self.id)["timeline"][0]
        self.assertEqual(row["provisional"],70)
        self.assertIsNone(row["total_tokens"])
        self.emit("task_complete",turn_id="abc")
        result=stats.summarize(self.id)
        row=result["timeline"][0]
        self.assertEqual((row["requests"],row["total_tokens"],row["reading_source"]),(2,180,"turn"))
        self.assertNotIn("provisional",row)
        self.assertNotIn("fake-private",str(result))
        self.assertNotIn(self.id,str(result))

    def test_explicit_counts_recover_overlapped_turn(self):
        self.emit("turn_context",turn_id="old",model="demo")
        self.replies()
        self.emit("task_complete",turn_id="abc")
        self.assertEqual(stats.summarize(self.id)["timeline"][1]["output_tokens"],20)

    def test_damaged_final_request_makes_previous_partial_unsafe(self):
        self.replies()
        with self.file.open("ab") as f:
            f.write(b'{"type":"token_usage_record","payload":\n')
        self.emit("task_complete",turn_id="abc")
        self.assertIsNone(stats.summarize(self.id)["timeline"][0]["total_tokens"])

    def test_verified_request_counts_override_inexact_deltas(self):
        counts=dict(input_tokens=20,cached_input_tokens=0,output_tokens=2,reasoning_output_tokens=1,total_tokens=22)
        self.emit("task_started",turn_id="abc")
        self.replies()
        self.emit("token_count",turn_id="abc",info=dict(total_token_usage=counts,last_token_usage=counts))
        self.emit("task_complete",turn_id="abc")
        row=stats.summarize(self.id)["timeline"][0]
        self.assertTrue(row["reconciled"])
        self.assertEqual(row["total_tokens"],180)

    def test_unverified_request_counters_never_enter_results(self):
        for numbers,thread,end in [((1,3),None,"task_complete"),((1,),"other","task_complete"),
                                   ((1,),None,"turn_aborted")]:
            self.file.write_bytes(b"")
            self.replies(numbers,thread)
            self.emit(end,turn_id="abc")
            row=stats.summarize(self.id)["timeline"][0]
            self.assertIsNone(row["total_tokens"])
            self.assertNotIn("provisional",row)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.id = str(uuid.uuid4())
        self.file = self.root / "sessions" / "2025" / ("rollout-2025-01-01T00-00-00-" + self.id + ".jsonl")
        self.file.parent.mkdir(parents=True)
        self.file.touch()
        self.enter_patch(patch.object(os, "environ", dict(os.environ, CODEX_HOME=str(self.root))))
        self.lookup_patch = patch.object(stats, "_lookup", return_value=str(self.file))
        self.lookup = self.enter_patch(self.lookup_patch)

    def enter_patch(self, obj):
        self.addCleanup(obj.stop)
        return obj.start()

    def emit(self, kind, **fields):
        if kind != "turn_context":
            fields["type"] = kind
            kind = "event_msg"
        with self.file.open("ab") as sink:
            row = {"type": kind, "payload": fields}
            sink.write(json.dumps(row).encode() + b"\n")

    def test_grouping_and_privacy(self):
        for model in ["test-a", "test-a", "test-b"]:
            self.emit("turn_context", turn_id="turn-private", model=model, effort="high", cwd="PRIVATE")
        self.emit("turn_context", turn_id="turn-2", model="test-b")
        for _ in range(2):
            self.emit("task_complete", turn_id="turn-private", last_agent_message="PRIVATE")
        self.emit("turn_aborted", turn_id="turn-2")
        self.emit("agent_message", message='PRIVATE "type":"turn_context"')
        result = stats.summarize(self.id)
        self.assertEqual([result[k] for k in ("turns", "completed", "aborted", "mixed")], [2, 1, 1, 1])
        self.assertEqual(result["models"], [{"model":"mixed", "effort":"high","turns":1},
                                            {"model":"test-b","effort":None,"turns":1}])
        for key in ["PRIVATE", "turn-private", self.id, self.root.name]:
            self.assertNotIn(key, str(result))
        self.assertTrue(all(v is None for v in result["usage"].values()))

    def test_usage(self):
        totals = dict(input_tokens=40, cached_input_tokens=10, output_tokens=5, total_tokens=45)
        for _ in range(2):
            self.emit("token_count", info={"total_token_usage":totals})
        self.assertEqual(stats.summarize(self.id)["usage"], totals)
        self.emit("token_count", info={"total_token_usage":{"total_tokens":12, "input_tokens":-1}})
        self.emit("token_count", info=None)
        result = stats.summarize(self.id)
        self.assertEqual(result["usage"]["total_tokens"], 12)
        self.assertIsNone(result["usage"]["input_tokens"])
        self.assertIsNone(result["usage"]["output_tokens"])
        self.assertIn("倒退", str(result["warnings"]))

    def test_path_and_id(self):
        with self.assertRaises(ValueError):
            stats.summarize("invalid")
        self.lookup.assert_not_called()
        outside = self.root / self.file.name
        outside.touch()
        other = self.file.with_name("rollout-" + str(uuid.uuid4()) + ".jsonl")
        other.touch()
        for bad in [None, str(outside), str(other), str(self.file.name)]:
            self.lookup.return_value = bad
            with self.assertRaises(ValueError) as error:
                stats.summarize(self.id)
            self.assertNotIn(self.id, str(error.exception))

    def test_incomplete_metadata_and_overlong_lines(self):
        with self.file.open("ab") as sink:
            sink.write(b'{"type":"event_msg","payload":\n')
            sink.write(b'{"type":"event_msg","payload":"' + b'x' * stats.MAX_LINE + b'"}\n')
        self.emit("turn_context", model="a", turn_id="one")
        result = stats.summarize(self.id)
        self.assertEqual(result["turns"], 1)
        self.assertIn("异常", str(result["warnings"]))

    def test_rpc_redaction(self):
        result = stats._metadata(json.dumps({"id":2, "result":{"thread":{"id": self.id, "path":str(self.file),
                                             "preview":"PRIVATE", "turns":[]}}}).encode(), rpc=True)
        self.assertEqual(result["result"]["thread"]["path"], str(self.file))
        self.assertNotIn("PRIVATE", str(result))

    def test_rpc_only_requests_metadata(self):
        self.lookup_patch.stop()
        self.emit("turn_context", model="example", turn_id="example-turn")
        path = str(self.file)
        if os.name == "nt":
            path = "\\\\?\\" + path
        messages = [{"id": 1, "result":{}}, {"method":"notification"},
                    {"id":2, "result":{"thread":{"id":self.id, "path":path, "ephemeral":False}}}]
        process = MagicMock()
        process.stdout = io.BytesIO(b"".join(json.dumps(x).encode() + b"\n" for x in messages))
        with patch.object(stats.recent, "codex_executable", return_value="codex"), patch.object(stats.subprocess, "Popen", return_value=process):
            result = stats.summarize(self.id)
        requests = [json.loads(arg.args[0]) for arg in process.stdin.write.call_args_list]
        self.assertEqual([request["method"] for request in requests], ["initialize", "initialized", "thread/read"])
        self.assertEqual(requests[-1]["params"], {"threadId":self.id, "includeTurns":False})
        self.assertEqual(result["turns"], 1)

    def start(self, tid, effort="high", explicit=True):
        if explicit:
            self.emit("task_started", turn_id=tid)
        self.emit("turn_context", turn_id=tid, model="test-a", effort=effort)

    def counter(self, n, previous=None, **fields):
        def counts(factor):
            return dict(input_tokens=100*factor, cached_input_tokens=80*factor, output_tokens=30*factor,
                        reasoning_output_tokens=10*factor, total_tokens=130*factor)
        info = {"total_token_usage": counts(n)}
        if previous is not None:
            info["last_token_usage"] = counts(n-previous)
        self.emit("token_count", info=info, **fields)

    def test_timeline_complete_turns_with_repeated_counters_and_model_change(self):
        self.start("first-turn")
        self.counter(2, 0)
        self.counter(2, 0)
        self.counter(5, 2)
        self.emit("task_complete", turn_id="first-turn")
        self.start("second-turn", "low")
        self.emit("turn_context", turn_id="second-turn", model="test-b", effort="low")
        self.counter(6, 5, turn_id="second-turn")
        self.emit("task_complete", turn_id="second-turn")
        r = stats.summarize(self.id)
        rows = r["timeline"]
        self.assertEqual(rows[0], dict(index=1, model="test-a", effort="high", status="completed",
                                       input_tokens=500, cached_input_tokens=400, output_tokens=150,
                                       reasoning_output_tokens=50, total_tokens=650))
        self.assertEqual(rows[1], dict(index=2, model="mixed", effort="low", status="completed",
                                       input_tokens=100, cached_input_tokens=80, output_tokens=30,
                                       reasoning_output_tokens=10, total_tokens=130))
        self.assertEqual(r["usage"]["total_tokens"], 780)
        self.assertNotIn("first-turn", str(rows))

    def test_timeline_first_counter_unverified_followed_by_baselined_turn(self):
        self.start("first")
        self.counter(100, 99)
        self.emit("task_complete", turn_id="first")
        self.start("second")
        self.counter(104)
        self.emit("task_complete", turn_id="second")
        rows = stats.summarize(self.id)["timeline"]
        self.assertIsNone(rows[0]["total_tokens"])
        self.assertEqual(rows[1]["total_tokens"], 520)

    def test_timeline_no_start_no_zero_baseline(self):
        self.start("first", explicit=False)
        self.counter(5, 0)
        self.emit("task_complete", turn_id="first")
        self.assertIsNone(stats.summarize(self.id)["timeline"][0]["total_tokens"])

    def test_timeline_partial_turns_do_not_contribute(self):
        self.start("stop")
        self.counter(1, 0)
        self.emit("turn_aborted", turn_id="stop")
        self.start("pending")
        self.counter(3)
        rows = stats.summarize(self.id)["timeline"]
        self.assertEqual([r["status"] for r in rows], ["aborted", "open"])
        self.assertTrue(all(r["total_tokens"] is None for r in rows))

    def test_timeline_overlap_boundaries_rollback_missing_event(self):
        self.start("a")
        self.counter(1, 0)
        self.start("b")
        self.counter(3)
        self.emit("task_complete", turn_id="b")
        self.emit("task_complete", turn_id="a")
        self.counter(9)
        self.start("c")
        self.counter(10)
        self.counter(8)
        self.emit("task_complete", turn_id="c")
        self.start("d")
        self.emit("token_count", info=None)
        self.counter(19)
        self.emit("task_complete", turn_id="d")
        self.start("e")
        self.counter(20, turn_id="not-e")
        self.emit("task_complete", turn_id="e")
        r = stats.summarize(self.id)
        self.assertTrue(all(t["total_tokens"] is None for t in r["timeline"]))
        self.assertIn("倒退", str(r["warnings"]))
        self.assertIn("重叠", str(r["warnings"]))

    def test_timeline_missing_fields_not_inferred(self):
        self.counter(9)
        self.start("a")
        self.emit("token_count", info={"total_token_usage":{"total_tokens":1180}})
        self.emit("task_complete", turn_id="a")
        row = stats.summarize(self.id)["timeline"][0]
        self.assertEqual(row["total_tokens"], 10)
        self.assertIsNone(row["input_tokens"])
        self.assertIsNone(row["reasoning_output_tokens"])


if __name__ == "__main__":
    unittest.main()
