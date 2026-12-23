"""In-memory examples only. No Codex account, session files or network needed."""
from datetime import datetime, timedelta, timezone
from io import BytesIO
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import periods
import thread_stats


EAST = timezone(timedelta(hours=8))
NOW = datetime(2025, 1, 1, 17, 0, tzinfo=EAST)
MIDNIGHT = "2024-12-31T16:00:00Z"


def row(index=1, stamp=MIDNIGHT, **changes):
    record = dict(index=index, model="demo", effort="high", status="completed",
                  input_tokens=500, cached_input_tokens=350, output_tokens=40,
                  reasoning_output_tokens=25, total_tokens=540)
    if stamp is not None:
        record["ended_at"] = stamp
    record.update(changes)
    return record


def summary(*rows, now=NOW):
    return periods.summarize({"thread-a": {"timeline": list(rows)}}, now)


def fixture(stamp, duplicate=None, event="task_complete"):
    # All the earlier timestamps fall on a different local calendar day.
    total = dict(input_tokens=500, cached_input_tokens=350, output_tokens=40, total_tokens=540)
    start = "2024-12-31T15:00:00Z"
    tid = "private-id"
    entries = [
        {"timestamp": start, "type": "event_msg", "payload": {"type": "task_started", "turn_id": tid}},
        {"timestamp": start, "type": "turn_context", "payload": {"turn_id": tid, "model": "demo"}},
        {"timestamp": start, "type": "event_msg", "payload": {"type": "token_count", "info": {
            "last_token_usage": total, "total_token_usage": total}}},
    ]
    for ts in ([stamp] if duplicate is None else [stamp, duplicate]):
        entries.append({"timestamp": ts, "type": "event_msg", "payload": {
            "type": event, "turn_id": tid, "last_agent_message": "discard-this-text"}})
    content = b"\n".join(json.dumps(item).encode() for item in entries)
    return thread_stats._summarize(BytesIO(content))


class Periods(unittest.TestCase):
    def test_completion_only_and_no_transcript_or_id(self):
        stamp = "2024-12-31T16:00:00.123456789Z"
        data = fixture(stamp)
        self.assertEqual(data["timeline"][0]["ended_at"], stamp)
        self.assertEqual(periods.summarize({"abc": data}, NOW)["today"]["fresh"], 190)
        for text in ("private-id", "discard-this-text", "2024-12-31T15"):
            self.assertNotIn(text, json.dumps(data))
        self.assertNotIn("ended_at", fixture(stamp, event="turn_aborted")["timeline"][0])

    def test_bad_or_conflicting_completion_times_never_leak(self):
        for stamp in (None, "", "2025-02-30T00:00:00Z", "private-id", "2025-01-01T00:00:00",
                      "2024-12-31T16:00:00Z discard-this-text", 5):
            self.assertNotIn("ended_at", fixture(stamp)["timeline"][0])
        self.assertNotIn("ended_at", fixture(MIDNIGHT, "2025-01-01T23:18:00Z")["timeline"][0])

    def test_local_midnight_monday_and_year_boundary(self):
        result = summary(
            row(1),                                  # Wed Jan 1, midnight
            row(2, "2024-12-31T15:59:59.999Z"),     # Tue Dec 31
            row(3, "2024-12-30T00:00:00+08:00"),    # Mon Dec 30
            row(4, "2024-12-29T23:59:59+08:00"),    # Sun Dec 29
        )
        self.assertEqual(set(result), {"today", "week", "month", "all"})
        for key, n in (("today", 1), ("week", 3), ("month", 1), ("all", 4)):
            self.assertEqual(result[key], dict(fresh=n*190, inputs=n*150, output=n*40,
                                               cached=n*350, count=n, threads=1, unknown=0))

    def test_month_precedes_week_and_future_day_excluded(self):
        now = datetime(2025, 1, 8, 10, tzinfo=EAST)
        r = summary(row(1), row(2, "2025-01-06T00:00:00+08:00"),
                    row(3, "2025-01-09T08:00:00+08:00"), now=now)
        self.assertEqual([r[k]["count"] for k in ("today", "week", "month")], [0, 1, 2])

    def test_duplicate_topics_and_same_index_in_another_thread(self):
        reports = {
            "abc": {"timeline": [row(), row()], "usage": {"total_tokens": 100000}},
            "ABC": {"timeline": [row()]},
            "def": {"timeline": [row()], "usage": {"total_tokens": 200000}},
        }
        for totals in periods.summarize(reports, NOW).values():
            self.assertEqual((totals["count"], totals["threads"], totals["fresh"]), (2, 2, 380))
            self.assertEqual(totals["unknown"], 0)
        conflicting = summary(row(), row(input_tokens=600, total_tokens=640))
        self.assertEqual((conflicting["all"]["count"], conflicting["all"]["unknown"]), (0, 1))

    def test_unusable_turns_and_missing_timestamp(self):
        r = summary(row(1, None), row(2, "not a date"), row(3, status="open"),
                    row(4, status="aborted"), row(5, model="mixed"), row(6, effort="mixed"),
                    row(7, cached_input_tokens=501), row(8, total_tokens=None),
                    row(9, output_tokens=False), row(10, input_tokens=-1),
                    row(11, "2024-12-01T00:00:00Z", input_tokens=None))
        for period in ("today", "week", "month"):
            self.assertEqual(r[period], dict(fresh=None, inputs=None, cached=None, output=None,
                                             count=0, threads=0, unknown=10))
        self.assertEqual(r["all"]["count"], 2)
        self.assertEqual(r["all"]["unknown"], 9)
        self.assertEqual(r["all"]["fresh"], 380)

    def test_no_data_is_distinct_from_measured_zero(self):
        for value in periods.summarize({}).values():
            self.assertEqual(value, dict(fresh=None, inputs=None, output=None, cached=None,
                                         count=0, threads=0, unknown=0))
        zero = summary(row(cached_input_tokens=500, output_tokens=0, total_tokens=500, reasoning_output_tokens=0))
        self.assertEqual(zero["today"], dict(fresh=0, inputs=0, output=0, cached=500, count=1, threads=1, unknown=0))
        old = periods.summarize({"x": {"turns": 3, "usage": {"total_tokens": 5000}}})
        self.assertIsNone(old["all"]["fresh"])
        self.assertEqual(old["all"]["unknown"], 3)

    def test_default_calendar_uses_host_local_time(self):
        instant = datetime(2025, 1, 1, 20, tzinfo=timezone.utc)
        result = summary(row(stamp=instant.isoformat()), now=instant.astimezone().date())
        self.assertEqual(result["today"]["count"], 1)


if __name__ == "__main__":
    unittest.main()
