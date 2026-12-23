"""Local, opt-in PostModelRequest counters. No messages or transcripts."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import uuid

import handoff


SCHEMA = """
CREATE TABLE IF NOT EXISTS runs(
    run_id INTEGER PRIMARY KEY, task TEXT NOT NULL, root TEXT NOT NULL,
    kind TEXT, difficulty TEXT, started TEXT NOT NULL, enabled INTEGER NOT NULL,
    outcome TEXT, thread_key TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS one_task ON runs(task) WHERE enabled=1;
CREATE TABLE IF NOT EXISTS attempts(
    run_id INTEGER NOT NULL, saved TEXT NOT NULL, turn TEXT NOT NULL,
    model TEXT, status TEXT NOT NULL, agent INTEGER NOT NULL,
    input_tokens INTEGER, cached_input_tokens INTEGER,
    output_tokens INTEGER, reasoning_output_tokens INTEGER, total_tokens INTEGER,
    cache_write_input_tokens INTEGER, sampling_kind TEXT, attempt_number INTEGER,
    event_key TEXT
);
CREATE INDEX IF NOT EXISTS run_attempts ON attempts(run_id, model, turn);
"""

TOKEN_DETAILS = ("input_tokens", "cached_input_tokens", "cache_write_input_tokens",
                 "output_tokens", "reasoning_output_tokens")


def upgrade(db):
    # Keep already recorded attempts made before the hook supplied retry metadata.
    if not any(r["name"] == "thread_key" for r in db.execute("PRAGMA table_info(runs)")):
        db.execute("ALTER TABLE runs ADD COLUMN thread_key TEXT")
        db.execute("DROP INDEX IF EXISTS one_root")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS one_directory ON runs(root) WHERE enabled=1 AND thread_key IS NULL")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS one_thread ON runs(thread_key) WHERE enabled=1")
    columns = {row["name"] for row in db.execute("PRAGMA table_info(attempts)")}
    for field in ("cache_write_input_tokens INTEGER", "sampling_kind TEXT",
                  "attempt_number INTEGER", "event_key TEXT"):
        if field.split()[0] not in columns:
            db.execute("ALTER TABLE attempts ADD COLUMN " + field)
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS one_attempt ON attempts(event_key)")


def database():
    return handoff.database().with_name("metrics.sqlite3")


def connect(mode):
    db = sqlite3.connect(database().as_uri() + "?mode=" + mode, uri=True, timeout=2)
    db.row_factory = sqlite3.Row
    return db


def now():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def project_path(value):
    if not isinstance(value, str):
        raise ValueError("缺少项目目录")
    # Codex may pass an extended-length Windows drive path to an ordinary cwd.
    if os.name == "nt" and value.startswith("\\\\?\\") and re.match(r"[a-zA-Z]:\\", value[4:]):
        value = value[4:]
    return Path(value)


def directory(value):
    path = project_path(value)
    if not path.is_absolute() or path == path.parent or path.resolve() != path or not path.is_dir():
        raise ValueError("需要具体且有效的项目目录")
    return os.path.normcase(os.fspath(path))


def checkpoint_root(task):
    with closing(sqlite3.connect(handoff.database().as_uri() + "?mode=ro", uri=True)) as db:
        row = db.execute("SELECT data FROM saves WHERE id=? ORDER BY revision DESC LIMIT 1",
                         (task,)).fetchone()
    if not row:
        raise ValueError("先为该任务保存手动断点")
    return directory(json.loads(row[0])["project"])


def thread_hash(value):
    if isinstance(value, str):
        try:
            return hashlib.sha256(uuid.UUID(value).bytes).hexdigest()
        except ValueError:
            pass
    return None


def configure(action, task, kind=None, difficulty=None, outcome=None, thread=None):
    if action == "on":
        root = checkpoint_root(task)
        key = thread_hash(thread)
        if thread is not None and not key:
            raise ValueError("指定的对话 ID 无效")
        if kind is not None:
            kind = kind.strip()
            if not kind or len(kind) > 64 or not kind.isprintable():
                raise ValueError("任务类型限 1 至 64 个可显示字符")
    elif not database().is_file():
        raise ValueError("尚未为该任务启用模型记录")
    with closing(connect("rwc" if action == "on" else "rw")) as db, db:
        if action == "on":
            db.executescript(SCHEMA)
        db.execute("BEGIN IMMEDIATE")
        if action == "on":
            upgrade(db)
        last = db.execute("SELECT * FROM runs WHERE task=? ORDER BY run_id DESC LIMIT 1",
                          (task,)).fetchone()
        if action == "on":
            if last and last["enabled"]:
                if (last["root"], last["kind"], last["difficulty"], last["thread_key"]) != (root, kind, difficulty, key):
                    raise ValueError("请先关闭前一段记录，再更改分类、目录或对话")
            else:
                if db.execute("""SELECT 1 FROM runs WHERE enabled=1 AND thread_key IS ?
                              AND (? IS NOT NULL OR root=?)""", (key, key, root)).fetchone():
                    raise ValueError("该范围已有另一个任务正在记录，请先关闭它")
                db.execute("INSERT INTO runs(task,root,kind,difficulty,started,enabled,thread_key) VALUES(?,?,?,?,?,1,?)",
                           (task, root, kind, difficulty, now(), key))
        elif not last:
            raise ValueError("尚未为该任务启用模型记录")
        elif action == "off":
            db.execute("UPDATE runs SET enabled=0 WHERE run_id=?", (last["run_id"],))
        elif action == "outcome":
            if not db.execute("SELECT 1 FROM attempts WHERE run_id=?", (last["run_id"],)).fetchone():
                raise ValueError("该段尚无模型请求，不能关联验收结果")
            db.execute("UPDATE runs SET enabled=0,outcome=? WHERE run_id=?", (outcome, last["run_id"]))
    return status(task)


def tokens(usage):
    # Cache and reasoning counts are subsets of input and output respectively.
    def count(name):
        value = usage.get(name) if isinstance(usage, dict) else None
        return value if type(value) is int and 0 <= value < 2**53 else None

    inputs, outputs, total = map(count, ("input_tokens", "output_tokens", "total_tokens"))
    if total is None and inputs is not None and outputs is not None:
        total = inputs + outputs
    return (inputs, count("cached_input_tokens"), outputs, count("reasoning_output_tokens"),
            total, count("cache_write_input_tokens"))


def event_metadata(event):
    # https://github.com/openai/codex/blob/main/codex-rs/hooks/src/events/model_request.rs
    # A shared session can contain multiple issuing threads. Never persist raw IDs.
    def digest(parts):
        return hashlib.sha256(json.dumps(parts).encode()).hexdigest()

    thread = event.get("thread_id")
    session = event["session_id"]
    scope = [session, thread] if isinstance(thread, str) and thread and thread != session else [session]
    turn = digest([*scope, event["turn_id"]])
    number = event.get("attempt_number")
    if type(number) is not int or not 1 <= number < 2**32:
        number = None
    request = event.get("request_id")
    key = digest([turn, request, number]) if number and isinstance(request, str) and request.strip() else None
    kind = event.get("kind")
    if kind not in ("sampling", "foreground_compaction", "background_compaction"):
        kind = None
    return turn, kind, number, key


def match_run(db, event, cwd):
    # A subagent can share its parent's session_id. Only the issuing thread
    # is evidence of a match. Never widen a thread binding to its directory.
    session = thread_hash(event["session_id"])
    thread = thread_hash(event.get("thread_id"))
    if event.get("thread_id") is None and not (event.get("agent_id") or event.get("agent_type")):
        thread = session
    if thread:
        row = db.execute("SELECT * FROM runs WHERE enabled=1 AND thread_key=?", (thread,)).fetchone()
        if row:
            return row
    if session and session != thread and db.execute(
            "SELECT 1 FROM runs WHERE enabled=1 AND thread_key=?", (session,)).fetchone():
        return None
    if cwd != cwd.parent:
        return db.execute("SELECT * FROM runs WHERE enabled=1 AND thread_key IS NULL AND root=?",
                          (directory(str(cwd)),)).fetchone()
    return None


def capture_event(event):
    """One event per attempt. A turn may use several models and include retries."""
    if not isinstance(event, dict) or event.get("hook_event_name") != "PostModelRequest":
        return False
    if event.get("status") not in ("completed", "failed", "cancelled") or not database().is_file():
        return False
    if not all(isinstance(event.get(k), str) and event[k].strip() for k in ("session_id", "turn_id")):
        return False
    cwd = project_path(os.getcwd())
    if not isinstance(event.get("cwd"), str) or project_path(event["cwd"]) != cwd:
        return False
    with closing(connect("rw")) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if not any(r["name"] == "thread_key" for r in db.execute("PRAGMA table_info(runs)")):
            upgrade(db)
        row = match_run(db, event, cwd)
        if not row or checkpoint_root(row["task"]) != row["root"]:
            return False
        model = event.get("model")
        if not isinstance(model, str) or not re.fullmatch(r"[\w.:/@+-]{1,160}", model):
            model = None
        turn, kind, number, key = event_metadata(event)
        agent = event.get("agent_id")
        has_agent = isinstance(agent, str) and bool(agent.strip())
        # Repeat the enabled test in the insert, so an intervening off always wins.
        written = db.execute("""
            INSERT INTO attempts(run_id,saved,turn,model,status,agent,input_tokens,cached_input_tokens,
                                 output_tokens,reasoning_output_tokens,total_tokens,
                                 cache_write_input_tokens,sampling_kind,attempt_number,event_key)
            SELECT run_id,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM runs
            WHERE run_id=? AND root=? AND enabled=1
            ON CONFLICT(event_key) DO NOTHING
        """, (now(), turn, model, event["status"], int(has_agent), *tokens(event.get("token_usage")),
              kind, number, key, row["run_id"], row["root"]))
        return written.rowcount == 1


def settings(row):
    return {"id": row["task"], "run_id": row["run_id"], "enabled": bool(row["enabled"]),
            "scope": "thread" if "thread_key" in row.keys() and row["thread_key"] else "directory",
            "kind": row["kind"], "difficulty": row["difficulty"],
            "outcome": row["outcome"], "started": row["started"]}


def status(task=None):
    if not database().is_file():
        return {"items": []}
    with closing(connect("ro")) as db:
        rows = db.execute("""SELECT * FROM runs WHERE run_id IN
                          (SELECT MAX(run_id) FROM runs WHERE ? IS NULL OR task=? GROUP BY task)
                          ORDER BY run_id DESC""", (task, task))
        return {"items": [dict(settings(row), project=row["root"]) for row in rows]}


def report(task=None):
    """Return latest settings/segment per ID plus all observed segments."""
    latest, history = {}, []
    if database().is_file():
        with closing(connect("ro")) as db:
            db.execute("BEGIN")
            columns = {r["name"] for r in db.execute("PRAGMA table_info(attempts)")}
            # Only display complete component totals. The component counts overlap.
            details = "".join(
                f", CASE WHEN COUNT({field})=COUNT(*) THEN SUM({field}) END AS {field}"
                for field in TOKEN_DETAILS if field in columns)
            if "attempt_number" in columns:
                details += """,
                    CASE WHEN COUNT(attempt_number)=COUNT(*) THEN SUM(attempt_number>1) END AS retries,
                    CASE WHEN COUNT(sampling_kind)=COUNT(*) THEN SUM(sampling_kind!='sampling') END AS compactions"""
            rows = db.execute("SELECT * FROM runs WHERE ? IS NULL OR task=? ORDER BY run_id DESC",
                              (task, task))
            for row in rows:
                aggregate = """
                    SELECT COUNT(*) AS attempts, COUNT(DISTINCT turn) AS turns,
                           COUNT(CASE WHEN status='completed' THEN 1 END) AS completed,
                           COUNT(CASE WHEN status='failed' THEN 1 END) AS failed,
                           COUNT(CASE WHEN status='cancelled' THEN 1 END) AS cancelled,
                           COALESCE(SUM(agent),0) AS agent_attempts,
                           COUNT(total_tokens) AS usage_samples,
                           COALESCE(SUM(total_tokens),0) AS known_tokens,
                           CASE WHEN COUNT(total_tokens)=COUNT(*) THEN SUM(total_tokens) END AS total_tokens,
                           MAX(saved) AS last_saved
                """ + details
                source = " FROM attempts WHERE run_id=?"
                params = (row["run_id"],)
                overall = db.execute(aggregate + source, params).fetchone()
                models = db.execute(aggregate + ",model" + source + " GROUP BY model ORDER BY last_saved DESC", params)
                item = dict(settings(row), **dict(overall), models=[dict(m) for m in models])
                latest.setdefault(item["id"], item)
                if item["attempts"]:
                    history.append(item)
    return {"items": list(latest.values()), "runs": history}


def main():
    if sys.argv[1:] == ["hook"]:
        # A telemetry failure must never interrupt work or expose malformed input.
        try:
            if database().is_file():
                capture_event(json.loads(sys.stdin.buffer.read(1024 * 1024 + 1)))
        except Exception:
            pass
        return
    parser = argparse.ArgumentParser(description="按任务记录本机模型请求，不读取对话正文")
    sub = parser.add_subparsers(dest="action", required=True)
    on = sub.add_parser("on")
    on.add_argument("task")
    on.add_argument("--kind")
    on.add_argument("--difficulty", choices=["simple", "normal", "hard"])
    on.add_argument("--thread", metavar="UUID", help="仅记录指定对话，可跨工作目录")
    sub.add_parser("off").add_argument("task")
    end = sub.add_parser("outcome", help="记录本段验收结论并停止记录")
    end.add_argument("task")
    end.add_argument("outcome", choices=["passed", "failed", "partial"])
    for name in ("report", "status"):
        sub.add_parser(name).add_argument("task", nargs="?")
    args = parser.parse_args()
    if args.action in ("report", "status"):
        result = (report if args.action == "report" else status)(args.task)
    else:
        result = configure(**vars(args))
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, RuntimeError, sqlite3.Error) as exc:
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        sys.exit(1)
