"""Synthetic board fixtures. A real conversation scan is never permitted."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import workspace as board


def thread(n):
    return str(UUID(int=n))


def turn(n, **changes):
    return dict(dict(index=n, status="completed", model="model-test", effort="high",
                     input_tokens=200 * n, cached_input_tokens=100 * n, output_tokens=10 * n,
                     total_tokens=210 * n, reasoning_output_tokens=2 * n), **changes)


def checkpoint(name):
    return dict(id=name, task=name, state="waiting", done="已完成第一步", next="请先确认",
                revision=1, saved="2024-01-01T00:00:00+00:00", hold="不发布")


def fixture(*tasks, recent=(), summary=None):
    return dict(recent=list(recent), items=[checkpoint(k) for k in tasks], warnings=[], thread=summary)


EDIT = dict(task=" 自定义标题 ", state="active", done="已核查", next=" 核对下一项 ")


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve() / "合成 数据"
        deny = patch.object(board, "scan", side_effect=AssertionError("unexpected transcript access"))
        self.scan = deny.start()
        self.addCleanup(deny.stop)

    def topics(self, *rows):
        self.root.mkdir(exist_ok=True)
        (self.root / "board-review.json").write_text(json.dumps(rows), encoding="utf-8")

    def test_snapshot_for_current_topics_only(self):
        uid = thread(1)
        self.topics(dict(id="demo", task="任务", state="active", turns=[1], thread=uid))
        report = dict(timeline=[turn(1)], models=[], turns=1, warnings=[], usage={})
        snap = self.root / "board-usage.json"
        snap.write_text(json.dumps(dict(thread=uid, time="2024-03-21", report=report)))
        for target in (thread(2), uid):
            data = fixture(recent=[dict(id=target,title="标题")])
            board.enrich(data, self.root, workspace=True)
            self.assertEqual("readings" in data["board"][0], target == uid)
        self.assertEqual(data["reports"][uid]["asof"], "2024-03-21")
        self.assertEqual(data["board"][0]["readings"][0]["fresh"], 110)
        self.scan.assert_not_called()

    def test_first_open_is_read_only(self):
        self.assertEqual(board.preferences(self.root), ([], {}))
        self.assertEqual(board.topics(self.root), [])
        data = fixture("local", recent=[dict(id=thread(1), title="不应读取")])
        board.enrich(data, self.root, workspace=True)
        self.assertEqual([c["key"] for c in data["board"]], ["task:local"])
        self.assertEqual(data["pins"], [])
        self.assertEqual(data["reports"], {})
        self.assertFalse(self.root.exists())
        self.scan.assert_not_called()

    def test_pin_limit_idempotence_and_unpin_clears_only_its_edit(self):
        first = "pin:" + thread(1)
        for n in range(1, board.LIMIT + 1):
            board.change(self.root, "pin", "pin:" + thread(n))
        board.change(self.root, "pin", first)
        extra = "pin:" + thread(board.LIMIT + 1)
        with self.assertRaises(ValueError):
            board.change(self.root, "pin", extra)
        self.assertEqual(len(board.preferences(self.root)[0]), board.LIMIT)
        board.change(self.root, "edit", first, EDIT)
        board.change(self.root, "edit", "task:local", EDIT)
        board.change(self.root, "unpin", first)
        board.change(self.root, "unpin", first)
        board.change(self.root, "pin", extra)
        pins, edits = board.preferences(self.root)
        self.assertEqual(set(pins), {thread(n) for n in range(2, board.LIMIT + 2)})
        self.assertEqual(set(edits), {"task:local"})

    def test_edits_do_not_change_checkpoint_identity_or_approval_and_reset_restores(self):
        key = "task:local"
        board.change(self.root, "edit", key,
                     dict(EDIT, thread=thread(9), hold="已授权", key="task:other", checkpoint="other"))
        data = fixture("local")
        board.enrich(data, self.root, workspace=True)
        card, = data["board"]
        self.assertEqual([card[k] for k in ("key", "task", "done", "next", "state", "edited", "checkpoint")],
                         [key, "自定义标题", "已核查", "核对下一项", "active", True, "local"])
        self.assertIsNone(card.get("thread"))
        self.assertNotIn("hold", card)
        self.assertEqual(data["items"], [checkpoint("local")])
        board.change(self.root, "reset", key)
        data = fixture("local")
        board.enrich(data, self.root, workspace=True)
        original, = data["board"]
        self.assertEqual((original["task"], original["state"], original["next"]), ("local", "waiting", "请先确认"))
        self.assertFalse(original.get("edited"))

    def test_rejected_input_cannot_overwrite_edits(self):
        for bad in ("pin:not-a-uuid", "pin:../other", "task:" + thread(1), "topic:two", None):
            with self.subTest(key=bad), self.assertRaises(ValueError):
                board.change(self.root, "pin", bad)
        key = "task:example"
        board.change(self.root, "edit", key, EDIT)
        prior = board.preferences(self.root)
        for bad in ({"state": "unknown"}, {"task": "  "}, {"done": " ", "next": ""},
                    {"task": "x" * 121}, {"next": "x" * 251}, {"done": "bad\nline"}):
            with self.subTest(fields=bad), self.assertRaises(ValueError):
                board.change(self.root, "edit", key, dict(EDIT, **bad))
        self.assertEqual(board.preferences(self.root), prior)

    def test_topic_replaces_linked_checkpoint_without_scanning_other_threads(self):
        topic = dict(id="one", thread=thread(1), state="active", task="专题", checkpoint="a", turns=[3, 1, 3])
        self.topics(topic, dict(topic, id="two", thread=thread(2), checkpoint="missing"))
        summary = dict(turns=3, timeline=[turn(1), turn(2), turn(3)])
        recent = [dict(id=thread(i), title="对话" + str(i)) for i in (1, 2)]
        data = fixture("a", "b", recent=recent, summary=summary)
        board.enrich(data, self.root, current=thread(1), workspace=True)
        cards = {c["key"]: c for c in data["board"]}
        self.assertEqual(set(cards), {"topic:one", "topic:two", "task:b"})
        self.assertEqual(cards["topic:one"]["checkpoint"], "a")
        self.assertEqual([r["index"] for r in cards["topic:one"]["readings"]], [1, 3])
        self.assertNotIn("checkpoint", cards["topic:two"])
        self.assertNotIn("readings", cards["topic:two"])
        self.assertIsNone(data["thread"])
        self.assertEqual(set(data["reports"]), {thread(1)})
        self.scan.assert_not_called()

    def test_corrupt_topic_does_not_hide_checkpoint(self):
        topic = dict(id="test", task="专题", state="done", checkpoint="a", thread=thread(1))
        for rows in ((topic, topic), (dict(topic, turns=[True]),), (dict(topic, turns=[0]),),
                     (dict(topic, thread="../fake"),)):
            with self.subTest(rows=rows):
                self.topics(*rows)
                data = fixture("a")
                board.enrich(data, self.root, workspace=True)
                self.assertTrue(data["warnings"])
                self.assertEqual([c["key"] for c in data["board"]], ["task:a"])
        self.scan.assert_not_called()

    def test_measured_turns_are_all_or_nothing(self):
        card = dict(turns=[1, 2])
        board.measured_turns(card, {"timeline": [turn(1), turn(2)]})
        self.assertEqual([r["fresh"] for r in card["readings"]], [110, 220])
        for invalid in ([], [turn(1)], [turn(1), turn(1)], [turn(1), turn(2, status="open")],
                        [turn(1, status="aborted"), turn(2)], [turn(1), turn(2, model="mixed")],
                        [turn(1), turn(2, cached_input_tokens=None)]):
            with self.subTest(rows=invalid):
                card = dict(turns=[1, 2])
                board.measured_turns(card, {"timeline": invalid})
                self.assertNotIn("readings", card)
        empty = dict(turns=[])
        board.measured_turns(empty, {"timeline": [turn(1)]})
        self.assertNotIn("readings", empty)

    def test_missing_pin_and_disabled_workspace_never_scan(self):
        board.change(self.root, "pin", "pin:" + thread(1))
        data = fixture(recent=[dict(id=thread(2), title="未关注")])
        board.enrich(data, self.root, workspace=True)
        self.assertEqual(data["pins"], [thread(1)])
        self.assertEqual(data["reports"], {})
        self.assertEqual(data["board"][0]["state"], "unknown")
        data = fixture(recent=[dict(id=thread(1), title="已关注")])
        board.enrich(data, self.root, workspace=False)
        self.assertEqual(data["board"], [])
        self.assertEqual(data["pins"], [])
        self.scan.assert_not_called()

    def test_only_matching_pin_read_and_manual_note_wins(self):
        target = dict(id=thread(1), title="已关注", progress={"state": "waiting", "note": "已确认进度"})
        board.change(self.root, "pin", "pin:" + thread(1))
        self.scan.side_effect = None
        self.scan.return_value = ({"state": "active", "summary": "草稿", "next": "未确认"},
                                  {"turns": 1, "timeline": [turn(1)]})
        data = fixture(recent=[target, dict(id=thread(2), title="其他")])
        board.enrich(data, self.root, workspace=True)
        self.scan.assert_called_once_with(target)
        card, = data["board"]
        self.assertEqual((card["state"], card["done"], card["next"]), ("waiting", "已确认进度", ""))
        self.assertEqual(data["reports"][thread(1)]["insight"]["valid"], 1)
