"""Local, single-use task tickets for explicit multi-tool reviews."""
from contextlib import closing, contextmanager
from datetime import datetime, timezone, timedelta
import json
import re
import sqlite3
from statistics import median
from uuid import uuid4

import ratings
import token_hub


SOURCES = ("codex", *token_hub.SOURCES)
DISPLAY_LIMIT = 100
_PRIVATE_LABEL = re.compile(
    r"^(?:sk-|gh[pousr]_|github_pat_|AIza|AKIA|Bearer[.:]|eyJ|__proto__$|constructor$|prototype$)"
    r"|://|@[^/]+\.[a-z]{2,}$"
    r"|(?:^|[._:-])(?:api[_-]?key|password|secret|credential|access[_-]?token)(?:[._:-]|$)",
    re.IGNORECASE,
)
_SCHEMA = """CREATE TABLE IF NOT EXISTS tasks (
    seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, source TEXT NOT NULL,
    title TEXT NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL, difficulty TEXT NOT NULL,
    mode TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    records TEXT NOT NULL DEFAULT '[]', digest TEXT UNIQUE, model TEXT, output INTEGER,
    vote TEXT, accepted TEXT
)"""


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def _event_time(db):
    # Windows may return the same clock tick for creation and later acceptance.
    # The write transaction serializes both operations across board instances.
    stamp = _now()
    latest = max((value or "" for value in db.execute(
        "SELECT MAX(created),MAX(accepted) FROM tasks").fetchone()))
    if latest >= stamp:
        return (datetime.fromisoformat(latest)+timedelta(microseconds=1)).isoformat(timespec="microseconds")
    return stamp


def _table(db, name):
    return db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone()


@contextmanager
def _open(root, write=False):
    path = root / "portable.sqlite3"
    if path.is_symlink():
        raise ValueError("多工具任务库不能使用链接文件")
    if not write and not path.exists():
        yield None
        return
    if write:
        root.mkdir(parents=True, exist_ok=True)
    uri = path.absolute().as_uri() + ("?mode=rwc" if write else "?mode=ro")
    with closing(sqlite3.connect(uri, uri=True)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        if write:
            db.execute(_SCHEMA)
            db.execute("CREATE INDEX IF NOT EXISTS cohorts ON tasks(source,model,kind,difficulty,scope)")
            db.execute("CREATE TABLE IF NOT EXISTS turns (digest TEXT PRIMARY KEY, task TEXT NOT NULL)")
        yield db if write or _table(db, "tasks") else None


def _text(value, limit):
    if not isinstance(value, str) or not value.isprintable() or not 1 <= len(value.strip()) <= limit:
        raise ValueError("请填写单行任务标题（最多 120 字）和完成标准（最多 64 字）")
    return value.strip()


def _plan(fields):
    unclassified = isinstance(fields, dict) and fields.get("difficulty") == fields.get("mode") == "unspecified"
    if (not isinstance(fields, dict) or fields.get("source") not in SOURCES
            or not token_hub.valid_label(fields.get("kind"))
            or not unclassified and (fields.get("difficulty") not in token_hub.LEVELS
                                     or fields.get("mode") not in ratings.MODES)):
        raise ValueError("请核对工具、任务类型、难度和策略")
    return dict(source=fields["source"], title=_text(fields.get("title"), 120),
                scope=_text(fields.get("scope"), 64), kind=fields["kind"],
                difficulty=fields["difficulty"], mode=fields["mode"])


def _usage(source, fields):
    if not isinstance(fields, dict) or fields.get("source") != source or source not in SOURCES:
        raise ValueError("用量来源与任务工具不一致")
    # Codex data comes from a trusted local report. Reuse the same counter whitelist.
    native = "gemini" if source == "codex" else source
    rows = token_hub.projected({"source": native, "rows": fields.get("rows")})
    if any(_PRIVATE_LABEL.search(row["model"] or "") for row in rows):
        raise ValueError("模型标识格式异常，仅可提供模型名称")
    return rows


def _digest(value):
    if not isinstance(value, str) or not re.fullmatch("[a-f0-9]{64}", value):
        raise ValueError("用量摘要无效")
    return value


def _seen(db, digest):
    return db.execute("SELECT 1 FROM tasks WHERE digest=?", (digest,)).fetchone() is not None


def has_digest(root, digest):
    """Used by the standalone snapshot importer to reject duplicate task data."""
    with _open(root) as db:
        return db is not None and _seen(db, _digest(digest))


def _standalone_import(root, digest):
    if not (root / "tokens.sqlite3").exists():
        return False
    with closing(token_hub.connect(root.absolute())) as db:
        return bool(_table(db, "imports") and db.execute(
            "SELECT 1 FROM imports WHERE key=?", (digest,)).fetchone())


def _lookup(db, key):
    if isinstance(key, str) and re.fullmatch("[a-f0-9]{32}", key):
        row = db.execute("SELECT * FROM tasks WHERE id=?", (key,)).fetchone()
        if row:
            return row
    raise ValueError("任务不存在，请刷新后重试")


def _public(db, row):
    # Never return raw JSON, a deduplication digest, or CLI text to the dashboard.
    task = _plan(dict(row))
    rows = _usage(row["source"], {"source": row["source"], "rows": json.loads(row["records"])}) \
        if row["status"] == "recorded" else []
    task.update(id=row["id"], created=row["created"], status=row["status"], rows=rows,
                vote=row["vote"], n=0, baseline=None, diff=None, output=row["output"])
    if (row["model"] or "").startswith("deepseek|"):
        task["service"] = "DeepSeek"
    if row["difficulty"] != "unspecified" and row["vote"] in ratings.ACCEPTED and row["model"] is not None:
        # A task accepted after this plan was created cannot become its baseline.
        query = """SELECT output FROM tasks WHERE seq<:seq AND accepted<:created
                   AND source=:source AND model=:model AND kind=:kind AND scope=:scope
                   AND difficulty=:difficulty AND status='recorded' AND output IS NOT NULL"""
        prior = [r["output"] for r in db.execute(query, dict(row))]
        task["n"] = len(prior)
        if len(prior) >= 3:
            task["baseline"] = median(prior)
            task["diff"] = task["baseline"] - task["output"]
    return task


def list_tasks(root):
    """Most recent cards first. Baselines still consider the full retained history."""
    with _open(root) as db:
        if db is None:
            return []
        rows = db.execute("SELECT * FROM tasks ORDER BY seq DESC LIMIT ?", (DISPLAY_LIMIT,))
        return [_public(db, row) for row in rows]


def _reserve_turns(db, task, fields):
    keys = fields["turn_keys"]
    if task["source"] != "codex" or not isinstance(keys, list) or not 1 <= len(keys) <= 100:
        raise ValueError("仅支持 1 至 100 个 Codex 轮次")
    try:
        db.executemany("INSERT INTO turns(digest,task) VALUES(?,?)",
                       ((_digest(key), task["id"]) for key in keys))
    except sqlite3.IntegrityError:
        raise ValueError("所选轮次重复，或已用于其他任务") from None


def _record(db, task, fields, digest=None, *, deepseek=False):
    rows = _usage(task["source"], fields)
    if "turn_keys" in fields:
        _reserve_turns(db, task, fields)
    model = rows[0]["model"] if len(rows) == 1 else None
    if not model or model.lower() in ("unknown", "mixed", "auto", "default", "unspecified", "n/a"):
        model = None
    if deepseek and model:
        # Use a distinct comparison key even if the reported model is a Claude alias.
        # The original model label remains unmodified in the displayed rows.
        model = "deepseek|" + model
    output = rows[0]["output"] if len(rows) == 1 else None
    db.execute("""UPDATE tasks SET status='recorded',records=?,digest=?,model=?,output=?,
                  vote=NULL,accepted=NULL WHERE id=?""",
               (json.dumps(rows), digest, model, output, task["id"]))


def change(root, action, key, fields=None):
    """The dashboard stores plans, counters and explicit feedback. It never launches tools."""
    if action == "new_task":
        if key != "":
            raise ValueError("请使用新任务入口")
        plan = _plan(fields)
        if plan["kind"] not in ratings.DEFAULTS and plan["kind"] not in token_hub.strategies(root):
            raise ValueError("请先在设置里添加该任务类型。")
        plan["id"] = uuid4().hex
        with _open(root, True) as db:
            plan["created"] = _event_time(db)
            db.execute("""INSERT INTO tasks(id,source,title,kind,scope,difficulty,mode,created)
                VALUES(:id,:source,:title,:kind,:scope,:difficulty,:mode,:created)""", plan)
        return plan["id"]

    with _open(root, True) as db:
        task = _lookup(db, key)
        status = task["status"]
        if status == "running":
            raise ValueError("任务正在运行，请等待本次运行结束")
        if action == "task_usage":
            if status not in ("pending", "failed", "unmeasured"):
                raise ValueError("已记录本次用量，不能覆盖")
            digest = _digest(fields.get("digest") if isinstance(fields, dict) else None)
            if _seen(db, digest) or _standalone_import(root, digest):
                raise ValueError("已导入同一份用量，不能重复计入任务")
            _record(db, task, fields, digest)
        elif action == "task_done":
            if status not in ("pending", "failed"):
                raise ValueError("任务已完成")
            db.execute("UPDATE tasks SET status='unmeasured' WHERE id=?", (key,))
        elif action == "task_rate":
            if status not in ("recorded", "unmeasured"):
                raise ValueError("请先完成任务，再评价结果")
            if fields not in (*ratings.ACCEPTED, "miss", "fail", "clear"):
                raise ValueError("无效评价")
            vote = None if fields == "clear" else fields
            accepted = (task["accepted"] or _event_time(db)) if vote in ratings.ACCEPTED else None
            db.execute("UPDATE tasks SET vote=?,accepted=? WHERE id=?", (vote, accepted, key))
        elif action == "delete_task":
            db.execute("DELETE FROM turns WHERE task=?", (key,))
            db.execute("DELETE FROM tasks WHERE id=?", (key,))
        else:
            raise ValueError("不支持此任务操作")


def claim(root, id):
    """Atomically reserve one pending external CLI plan before executing it."""
    with _open(root, True) as db:
        task = _lookup(db, id)
        if task["source"] == "codex" or task["status"] != "pending":
            raise ValueError("仅待执行的外部工具任务可启动一次")
        db.execute("UPDATE tasks SET status='running' WHERE id=?", (id,))
        return _public(db, _lookup(db, id))


def finish(root, id, usage=None, failed=False, *, deepseek=False):
    """Close a claimed plan. Failure never queues another execution."""
    with _open(root, True) as db:
        task = _lookup(db, id)
        if task["status"] != "running":
            raise ValueError("此任务当前未在终端运行")
        if failed or usage is None:
            db.execute("UPDATE tasks SET status=? WHERE id=?", ("failed" if failed else "unmeasured", id))
        else:
            if deepseek and task["source"] != "claude":
                raise ValueError("DeepSeek 独立配置仅用于 Claude Code 任务")
            _record(db, task, usage, deepseek=deepseek)
