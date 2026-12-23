"""Synthetic metadata only. Never opens a session or a database."""
import io
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import insights
import thread_stats


def row(i, **changes):
    data = dict(index=i, model="test", effort="xhigh", status="completed", input_tokens=3000,
                cached_input_tokens=2500, output_tokens=400, total_tokens=3400, reasoning_output_tokens=150)
    data.update(changes)
    return data


class Insights(unittest.TestCase):
    def analyze(self, timeline, usage=None):
        result = insights.analyze(dict(timeline=timeline, turns=len(timeline), usage=usage))
        for key, bound in (("focus", 12), ("advice", 50), ("reason", 60)):
            self.assertTrue(0 < len(result[key]) <= bound, result[key])
        return result

    def test_deltas_and_last_cumulative_are_not_added(self):
        base = {"input_tokens": 100, "cached_input_tokens": 60, "output_tokens": 80,
                "total_tokens": 180, "reasoning_output_tokens": 50}
        counter = dict(type="token_count", info=dict(total_token_usage=base, last_token_usage=base))
        events = [{"type": "event_msg", "payload": {"type": "task_started", "turn_id": "private"}},
                  {"type": "turn_context", "payload": {"turn_id": "private", "model": "demo", "effort": "ultra"}},
                  {"type": "event_msg", "payload": counter}, {"type": "event_msg", "payload": counter},
                  {"type": "event_msg", "payload": {"type": "task_complete", "turn_id": "private"}}]
        data = thread_stats._summarize(io.BytesIO(b"\n".join(json.dumps(e).encode() for e in events)))
        result = insights.analyze(data)
        self.assertEqual((result["fresh"], result["fresh_input"], result["high"]), (120, 40, 1))
        self.assertEqual(result["latest"], dict(index=1, model="demo", effort="ultra", input=40,
                                               cached=60, output=80, fresh=120))
        self.assertNotIn("private", str(result))

    def test_mixed_unfinished_and_inconsistent_rows_excluded(self):
        rows = [row(1, cached_input_tokens=1000), row(2, effort=None), row(3, model="mixed"),
                row(4, status="aborted"), row(5, cached_input_tokens=4000), row(6, effort="mixed"),
                row(7, total_tokens=None), row(8, status="open"), row(9, model=None)]
        r = self.analyze(rows, {"input_tokens": 200, "cached_input_tokens": 500, "output_tokens": 10})
        self.assertIsNone(r["fresh"])
        self.assertEqual((r["valid"], r["turns"], r["high"]), (2, 9, 7))
        self.assertEqual((r["peak"]["index"], r["latest"]["index"]), (1, 2))
        self.assertEqual(r["peak"]["fresh"], 2400)

    def test_missing_and_zero_are_distinct(self):
        r = self.analyze([row(1, output_tokens=True)], {"input_tokens": 34, "output_tokens": 8})
        self.assertIsNone(r["fresh"])
        self.assertIsNone(r["latest"])
        self.assertIsNone(r["peak"])
        self.assertEqual(r["output"], 8)
        r = self.analyze([], {"input_tokens": 10, "cached_input_tokens": 10, "output_tokens": 0})
        self.assertEqual(r["fresh"], 0)
        self.assertIsNone(insights.analyze({})["output"])
        self.assertEqual(insights.analyze({"turns": 4, "models": [{"effort": "xhigh", "turns": 2}]})["high"], 2)

    def test_recommendations_follow_observable_evidence(self):
        rows = [row(1), row(2, effort="ultra"), row(3)]
        self.assertIn("高档位", self.analyze(rows)["focus"])
        self.assertNotIn("对照", self.analyze(rows)["focus"])
        self.assertNotIn("降", self.analyze(rows[:1])["focus"])
        self.assertIn("重复", self.analyze(rows + [row(4, status="aborted"), row(5, status="aborted")])["focus"])
        usage = {"input_tokens": 1_021_000, "cached_input_tokens": 1_000_000, "output_tokens": 7000}
        r = self.analyze(rows, usage)
        self.assertIn("75%", r["reason"])
        self.assertIn("精简", r["focus"])
        r = self.analyze([row(1, input_tokens=24_000, total_tokens=24_400)])
        self.assertIn("单轮", r["focus"])

    def test_largest_is_by_uncached_input_plus_output_and_ties_use_latest(self):
        rows = [row(1, input_tokens=10_000, cached_input_tokens=9999, total_tokens=10_400), row(2), row(3)]
        r = self.analyze(rows)
        self.assertEqual(r["peak"]["index"], 3)
        self.assertIsNone(r["fresh"])
        self.assertEqual(r["latest"]["fresh"], 900)
