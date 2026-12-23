"""One explicit, local progress note per conversation. No chat or Git access."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import json
import re
import sqlite3
import sys

import handoff


STATES = ("active", "waiting", "done")
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.I | re.ASCII)


def database():
    return handoff.database().with_name("progress.sqlite3")


def notes():
    """Return the most recent note for each thread without creating any files."""
    path = database()
    if not path.is_file():
        return {}
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        rows = db.execute("SELECT thread, note, state, saved FROM progress ORDER BY saved DESC")
        return {key: {"note": note, "state": state, "saved": saved}
                for key, note, state, saved in rows}


def set_note(thread_id, note, state):
    if not isinstance(thread_id, str) or not UUID.fullmatch(thread_id):
        raise ValueError("需要完整的对话 UUID。")
    if (not isinstance(note, str) or not note.strip() or len(note) > 200
            or re.search(r"[\x00-\x1f\x7f-\x9f\u2028\u2029]", note)):
        raise ValueError("进度备注须为一行，限 1 至 200 字。")
    if state not in STATES:
        raise ValueError("状态仅支持 active、waiting 或 done。")
    key, note = thread_id.lower(), note.strip()
    path = database()
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""CREATE TABLE IF NOT EXISTS progress (
            thread TEXT PRIMARY KEY, note TEXT NOT NULL, state TEXT NOT NULL, saved TEXT NOT NULL)""")
        saved = datetime.now(timezone.utc).isoformat(timespec="microseconds")
        db.execute("""INSERT INTO progress(thread,note,state,saved) VALUES(?,?,?,?)
            ON CONFLICT(thread) DO UPDATE SET
              note=excluded.note, state=excluded.state, saved=excluded.saved""",
                   (key, note, state, saved))
    return {key: {"note": note, "state": state, "saved": saved}}


def main():
    parser = argparse.ArgumentParser(description="记录某条对话停在哪里，供本机工作面板使用")
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("list")
    command = actions.add_parser("set")
    command.add_argument("thread_id")
    command.add_argument("--note", required=True)
    command.add_argument("--state", choices=STATES, required=True)
    args = parser.parse_args()
    result = notes() if args.action == "list" else set_note(args.thread_id, args.note, args.state)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    try:
        main()
    except (OSError, ValueError, sqlite3.Error) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
