"""Calendar totals for the already selected conversations. No filesystem access."""
from datetime import date, datetime, timedelta

import insights
from thread_stats import parse_ended_at


def _day(turn, zone):
    stamp = parse_ended_at(turn.get("ended_at"))
    if stamp is None:
        return None
    try:
        # With zone=None, use the system's local offset at *that* instant.
        return stamp.astimezone(zone).date()
    except (OSError, ValueError, OverflowError):
        return None


def _unique_turns(reports, zone):
    """Group by conversation and turn number, never by topic, model, or title."""
    unique = {}
    missing = 0
    for thread, report in reports.items():
        if not isinstance(report, dict):
            continue
        rows = report.get("timeline")
        rows = rows if isinstance(rows, list) else []
        declared = report.get("turns")
        if type(declared) is int and declared > len(rows):
            missing += declared - len(rows)
        for row in rows:
            index = row.get("index") if isinstance(row, dict) else None
            if (not isinstance(thread, str) or not thread.strip()
                    or type(index) is not int or index < 1):
                missing += 1
                continue
            key = (thread.casefold(), index)
            day = _day(row, zone)
            # Use the same eligibility and uncached input basis as model review.
            counts = insights._complete_turn(row)
            if key in unique:
                other_day, other_counts = unique[key]
                if other_day != day:
                    day = None
                if other_counts != counts:
                    counts = None
            unique[key] = (day, counts)
    return unique, missing


def summarize(reports, now=None):
    """Sum complete turn deltas by local completion date, Monday-based week, and month.

    An aware test clock supplies its own timezone; otherwise use local calendar time.
    Undated rows are unknown in dated periods, even when usable for all-time totals.
    Known dates outside the period are skipped. No usable rows yield null sums.
    """
    if now is None:
        now = datetime.now()
    zone = now.tzinfo if isinstance(now, datetime) else None
    today = now.date() if isinstance(now, datetime) else now
    if not isinstance(today, date):
        raise TypeError("now must be a date or datetime")
    starts = {"today": today, "week": today - timedelta(days=today.weekday()),
              "month": today.replace(day=1), "all": None}
    turns, missing = _unique_turns(reports, zone)
    result = {}
    for period, start in starts.items():
        threads = set()
        unknown = missing
        count = inputs = output = cached = 0
        for (thread, _), (day, usage) in turns.items():
            if start is not None:
                if day is None:
                    unknown += 1
                    continue
                if not start <= day <= today:
                    continue
            if usage is None:
                unknown += 1
                continue
            threads.add(thread)
            count += 1
            inputs += usage["input"]
            output += usage["output"]
            cached += usage["cached"]
        result[period] = {
            "fresh": inputs + output if count else None,
            "inputs": inputs if count else None,
            "output": output if count else None,
            "cached": cached if count else None,
            "count": count, "threads": len(threads), "unknown": unknown,
        }
    return result
