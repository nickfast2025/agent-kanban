"""Optional Stop observations. Manual checkpoints remain authoritative."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sqlite3
import sys

import handoff


@contextmanager
def _open(write=False):
    path = handoff.database()
    if not path.is_file():
        raise ValueError("请先手动保存一次任务")
    db = sqlite3.connect(path.as_uri() + ("?mode=rw" if write else "?mode=ro"),
                         uri=True, timeout=2)
    db.row_factory = sqlite3.Row
    try:
        if write:
            db.execute("BEGIN IMMEDIATE")
        yield db
        if write:
            db.commit()
    finally:
        db.close()


def _ready(db):
    return bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='auto_tasks'").fetchone())


def _init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS auto_tasks (
        id TEXT PRIMARY KEY, project TEXT NOT NULL, revision INTEGER NOT NULL,
        armed INTEGER NOT NULL, generation INTEGER NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS auto_observations (
        seq INTEGER PRIMARY KEY, id TEXT NOT NULL, revision INTEGER NOT NULL,
        saved TEXT NOT NULL, snapshot TEXT NOT NULL)""")
    db.execute("CREATE INDEX IF NOT EXISTS by_task ON auto_observations(id, seq)")


def _tasks(db, key=None):
    if not _ready(db):
        return []
    rows = db.execute("""
        SELECT a.*, (SELECT MAX(s.revision) FROM saves s WHERE s.id=a.id) current_revision,
          (SELECT COUNT(*) FROM auto_observations o WHERE o.id=a.id) n,
          (SELECT MAX(seq) FROM auto_observations o WHERE o.id=a.id) last_seq
        FROM auto_tasks a WHERE ? IS NULL OR a.id=? ORDER BY a.id""", (key, key))
    return [dict(r, enabled=bool(r["armed"] and r["current_revision"] == r["revision"])) for r in rows]


def status(key=None):
    items = []
    if handoff.database().is_file():
        with _open() as db:
            for row in _tasks(db, key):
                last = db.execute("SELECT saved,revision FROM auto_observations WHERE seq=?",
                                  (row["last_seq"],)).fetchone()
                item = {k: row[k] for k in ("id", "project", "revision", "current_revision", "enabled")}
                item.update(count=row["n"], last_saved=last["saved"] if last else None,
                            last_revision=last["revision"] if last else None)
                items.append(item)
    return {"items": items}


def _manual(db, key):
    row = db.execute("SELECT revision,data FROM saves WHERE id=? ORDER BY revision DESC LIMIT 1",
                     (key,)).fetchone()
    if row is None:
        raise ValueError("未找到已保存的任务")
    return row["revision"], json.loads(row["data"])


def _folder(value):
    # Windows may report a drive path with the extended-length prefix.
    # Only strip that prefix on absolute drive paths, never UNC or devices.
    path = Path(value)
    if os.name == "nt" and path.root and re.fullmatch(r"\\\\\?\\[A-Za-z]:", path.drive):
        return Path(str(path)[4:])
    return path


def _validate(item):
    root = _folder(item["project"])
    if not root.is_absolute() or root == root.parent or not root.is_dir() or root.resolve() != root:
        raise ValueError("项目目录无效或已变更")
    files = item["snapshot"]["files"]
    if len(files) > 24 or _folder(handoff.database()).is_relative_to(root):
        raise ValueError("任务不符合自动观察范围")
    for name in files:
        path = Path(name)
        target = root / path
        if (path.anchor or ".." in path.parts or target.resolve() != target or
                any(part.lower() in (".git", ".ssh", ".aws", ".gnupg") for part in path.parts)
                or path.name.lower().startswith((".env", "id_rsa", "id_ed25519", "credentials"))
                or path.suffix.lower() in (".pem", ".key", ".pfx", ".p12")):
            raise ValueError("监测清单包含链接、敏感或无效路径，请先调整手动断点")
    return root


def toggle(key, enable):
    with _open(write=True) as db:
        if enable:
            revision, item = _manual(db, key)
            root = _validate(item)
            if item["state"] == "done":
                raise ValueError("已完成的任务无法开启自动观察")
            if any(t["enabled"] and t["id"] != key and _folder(t["project"]) == root for t in _tasks(db)):
                raise ValueError("该目录已有其他任务在自动观察，请先关闭")
            _init(db)
            db.execute("""INSERT INTO auto_tasks VALUES (?,?,?,1,1)
                ON CONFLICT(id) DO UPDATE SET revision=excluded.revision, project=excluded.project,
                generation=generation+1, armed=1""", (key, str(root), revision))
        elif _ready(db):
            db.execute("UPDATE auto_tasks SET armed=0,generation=generation+1 WHERE id=?", (key,))
    return status(key)


def _current(db, key, cwd):
    matches = [r for r in _tasks(db, key) if r["enabled"] and _folder(r["project"]) == cwd]
    return matches[0] if len(matches) == 1 else None


def capture(key=None):
    if not handoff.database().is_file():
        return {"result": "inactive"}
    cwd = _folder(Path.cwd().resolve())
    with _open() as db:
        scope = _current(db, key, cwd)
        if not scope:
            return {"result": "inactive_or_wrong_directory"}
        key = scope["id"]
        revision, item = _manual(db, key)
        if (revision != scope["revision"] or item["state"] == "done" or _validate(item) != cwd):
            return {"result": "stale"}
        baseline = item["snapshot"]
        previous = db.execute("SELECT snapshot FROM auto_observations WHERE seq=? AND revision=?",
                              (scope["last_seq"], revision)).fetchone()
        old = json.loads(previous[0]) if previous else baseline

    snapshot = handoff.snapshot(cwd, baseline["files"])
    if baseline["git"]["available"] and not snapshot["git"]["available"]:
        return {"result": "unavailable"}
    if snapshot == old:
        return {"result": "unchanged"}
    if not snapshot["git"]["available"] and not snapshot["files"]:
        return {"result": "unverified"}
    with _open(write=True) as db:
        # Re-check the opt-in, manual revision and prior observation under the write lock.
        if _current(db, key, cwd) != scope:
            return {"result": "stale"}
        saved = datetime.now(timezone.utc).isoformat(timespec="microseconds")
        db.execute("INSERT INTO auto_observations(id,revision,saved,snapshot) VALUES(?,?,?,?)",
                   (key, revision, saved, json.dumps(snapshot, ensure_ascii=False)))
    return {"result": "saved", "id": key, "revision": revision, "saved": saved}


def inspect(key, history=False):
    with _open() as db:
        revision, item = _manual(db, key)
        if not _ready(db):
            return {"items": []}
        rows = db.execute("""SELECT seq,revision,saved,snapshot FROM auto_observations
            WHERE id=? ORDER BY seq DESC LIMIT ?""", (key, 20 if history else 1))
        items = []
        for row in rows:
            snap = json.loads(row["snapshot"])
            entry = dict(id=key, seq=row["seq"], revision=row["revision"], saved=row["saved"],
                         current_revision=revision, git=snap["git"], watched=list(snap["files"]))
            if not history and row["revision"] == revision:
                _validate(item)
                entry["verification"] = handoff.compare(dict(item, snapshot=snap))
            elif not history:
                entry["verification"] = {"result": "stale", "changes": [],
                                         "limits": ["手动版本已更新，历史观察仅供参考"]}
            items.append(entry)
        return {"items": items}


def hook():
    # Stop must not emit logs, block completion or request another turn.
    try:
        event = json.loads(sys.stdin.buffer.read(2_097_153))
        if (isinstance(event, dict) and event.get("hook_event_name") == "Stop"
                and isinstance(event.get("cwd"), str) and Path(event["cwd"]).is_absolute()
                and _folder(event["cwd"]) == _folder(Path.cwd().resolve())):
            capture()
    except Exception:
        pass
    print("{}")


def main():
    parser = argparse.ArgumentParser(description="Agent Kanban · 可选的本地状态观察")
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("hook")
    sub.add_parser("status").add_argument("id", nargs="?")
    for action in ("on", "off", "capture", "inspect", "history"):
        sub.add_parser(action).add_argument("id")
    args = parser.parse_args()
    if args.action == "hook":
        hook()
        return
    if args.action == "status":
        result = status(args.id)
    elif args.action in ("on", "off"):
        result = toggle(args.id, args.action == "on")
    elif args.action == "capture":
        result = capture(args.id)
    else:
        result = inspect(args.id, history=args.action == "history")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        main()
    except (ValueError, OSError, RuntimeError, KeyError, sqlite3.Error) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        sys.exit(1)
