"""Agent Kanban 0.13.2. Local checkpoints and dashboard. Python 3.10+."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import uuid
from datetime import datetime, timezone


def database():
    default = Path.home() / ".agent-kanban"
    return Path(os.getenv("AGENT_KANBAN_HOME") or default).expanduser().resolve() / "handoff.sqlite3"


def git(root, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_TERMINAL_PROMPT="0", GIT_NO_LAZY_FETCH="1")
    return subprocess.run(
        ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "-C", str(root), *args],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=12, env=env,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )


def git_info(root):
    try:
        probe = git(root, "rev-parse", "--is-inside-work-tree")
        if probe.returncode or probe.stdout.strip() != b"true":
            return {"available": False}
        status = git(root, "status", "--porcelain=v1", "-z", "--untracked-files=normal", "--ignore-submodules=all")
        branch = git(root, "symbolic-ref", "--short", "-q", "HEAD")
        head = git(root, "rev-parse", "--verify", "HEAD")
        if status.returncode or (head.returncode and branch.returncode):
            return {"available": False}
        return {
            "available": True,
            "branch": branch.stdout.decode("utf-8", "replace").strip() or "(detached)",
            "commit": head.stdout.decode("ascii").strip() or "(unborn)",
            "dirty": bool(status.stdout),
            "status_digest": hashlib.sha256(status.stdout).hexdigest(),
        }
    except (OSError, subprocess.TimeoutExpired):
        return {"available": False}


def inspect_file(root, name):
    if not name or Path(name).anchor or ".." in Path(name).parts:
        raise ValueError("监测文件须使用项目内的相对路径")
    target = (root / name).resolve()
    if not target.is_relative_to(root):
        raise ValueError("监测文件超出项目范围")
    if not target.exists():
        return "missing"
    if not target.is_file() or target.stat().st_size > 8 * 1024 * 1024:
        raise ValueError("监测项须为 8 MiB 以内的普通文件")
    with target.open("rb") as stream:
        return hashlib.sha256(stream.read(8 * 1024 * 1024 + 1)).hexdigest()


def snapshot(root, names):
    return {"git": git_info(root), "files": {name: inspect_file(root, name) for name in names}}


def compare(item):
    root = Path(item["project"])
    if not root.is_dir() or root.resolve() != root:
        return {"result": "unavailable", "changes": [], "limits": ["工作目录缺失或指向已变更"]}
    old = item["snapshot"]
    try:
        new = snapshot(root, old["files"])
    except (OSError, ValueError, RuntimeError) as exc:
        return {"result": "unavailable", "changes": [], "limits": [str(exc)]}
    changes, limits = [], []
    for key, label in (("available", "Git 可用性"), ("branch", "分支"), ("commit", "提交"), ("status_digest", "工作区状态")):
        before, after = old["git"].get(key), new["git"].get(key)
        if before != after:
            changes.append(label if key == "status_digest" else f"{label} {before} → {after}")
    for name, value in new["files"].items():
        if old["files"][name] != value:
            changes.append(f"文件变动 {name}")
        if value == "missing":
            limits.append(f"文件缺失 {name}")
    if not new["git"]["available"]:
        limits.append("没有可用的 Git 状态，仅比较指定文件")
    if not new["files"]:
        limits.append("没有指定文件，不检查文件内容")
    checked = new["git"]["available"] or any(v != "missing" for v in new["files"].values())
    result = "changed" if changes else ("matched_checked_items" if checked else "unverified")
    return {"result": result, "changes": changes, "limits": limits, "checked_files": list(new["files"])}


def clean(value):
    if not value.strip() or len(value) > 2000:
        raise argparse.ArgumentTypeError("每项需要 1 至 2000 个字符")
    return value.strip()


def chat_id(value):
    try:
        return str(uuid.UUID(value))
    except ValueError:
        raise argparse.ArgumentTypeError("请使用有效的 Codex 对话 ID") from None


def cli():
    parser = argparse.ArgumentParser(description="Agent Kanban · local checkpoints")
    parser.add_argument("--version", action="version", version="0.13.2")
    sub = parser.add_subparsers(dest="mode", required=True)
    sub.add_parser("list")
    panel = sub.add_parser("panel", help="从本机断点生成工作面板")
    panel.add_argument("--inline", type=Path, metavar="DIRECTORY", help="同步生成对话用的面板")
    panel.add_argument("--check", type=clean, metavar="ID", help="额外核对指定任务的工作区变化")
    panel.add_argument("--thread", type=chat_id, metavar="UUID", help="额外汇总指定对话的配置与用量")
    panel.add_argument("--turn-note", type=clean, nargs=2, action="append", default=[],
                       metavar=("N", "TEXT"), help="为指定轮次附上本次复盘说明，不写入验收记录")
    panel.add_argument("--recent", nargs="?", type=int, const=100, default=0, help="读取当前账号的近期对话索引，最多 500")
    panel.add_argument("--view", choices=("home","tokens","overview","models","recent","advice","preferences","multi"), default="home")
    panel.add_argument("--open", action="store_true", help="用本机浏览器打开面板")
    panel.add_argument("--workspace", action="store_true", help="读取本机专题卡片并仅为已关注对话提取进度")
    panel.add_argument("--live", action="store_true", help="开启本机交互面板，关闭窗口或闲置 60 分钟后停止")
    for action in ("resume", "history", "save"):
        cmd = sub.add_parser(action)
        cmd.add_argument("id", type=clean)
        if action == "resume":
            cmd.add_argument("--revision", type=int)
    cmd.add_argument("--project", type=Path, required=True)
    cmd.add_argument("--thread", type=chat_id, metavar="UUID", help="将此版本链接到一个 Codex 对话")
    for field in ("task", "done", "checks", "next", "hold"):
        cmd.add_argument("--" + field, required=True, type=clean)
    cmd.add_argument("--state", choices=("active", "waiting", "done"), default="active")
    cmd.add_argument("--watch", action="append", default=[], type=clean)
    args = parser.parse_args()
    if args.mode not in ("list", "panel") and not re.fullmatch(r"[\w.-]{1,80}", args.id):
        parser.error("任务 ID 限 1 至 80 个汉字、字母、数字、横线、下划线或点")
    return args


def run(args):
    path = database()
    if args.mode == "panel":
        import dashboard
        if args.live:
            import live_board
            return live_board.serve(path, args)
        return dashboard.build(path, args)
    if args.mode == "save":
        root = args.project.expanduser().resolve(strict=True)
        if not root.is_dir() or root == root.parent or path.is_relative_to(root):
            raise ValueError("请指定具体的项目目录，且与断点库分开存放")
        if len(args.watch) > 24:
            raise ValueError("最多监测 24 个文件")
        data = {k: getattr(args, k) for k in ("task", "done", "checks", "next", "hold", "state")}
        data["project"] = str(root)
        if args.thread:
            data["thread"] = args.thread
        data["snapshot"] = snapshot(root, args.watch)
        path.parent.mkdir(parents=True, exist_ok=True)
    elif not path.exists():
        if args.mode == "list":
            return {"items": []}
        raise ValueError("尚无已保存的断点")

    db = sqlite3.connect(path.as_uri() + ("?mode=rwc" if args.mode == "save" else "?mode=ro"), uri=True)
    try:
        if args.mode == "save":
            db.execute("BEGIN IMMEDIATE")
            db.execute("CREATE TABLE IF NOT EXISTS saves (id TEXT, revision INTEGER, saved TEXT, data TEXT, PRIMARY KEY(id, revision))")
            prior = db.execute("SELECT revision,data FROM saves WHERE id=? ORDER BY revision DESC LIMIT 1", (args.id,)).fetchone()
            if prior and Path(json.loads(prior[1])["project"]) != root:
                raise ValueError("此任务 ID 已用于另一个工作目录，请换一个 ID")
            rev = prior[0] + 1 if prior else 1
            saved = datetime.now(timezone.utc).isoformat(timespec="microseconds")
            db.execute("INSERT INTO saves VALUES (?,?,?,?)", (args.id, rev, saved, json.dumps(data, ensure_ascii=False)))
            db.commit()
            return {"id": args.id, "revision": rev, "saved": saved, "storage": str(path), "snapshot": data["snapshot"]}
        if args.mode == "list":
            rows = db.execute("SELECT id,revision,saved,data FROM saves JOIN (SELECT id,max(revision) AS revision FROM saves GROUP BY id) USING(id,revision) ORDER BY saved DESC")
        elif args.mode == "resume" and args.revision is not None:
            rows = db.execute("SELECT * FROM saves WHERE id=? AND revision=?", (args.id, args.revision))
        else:
            rows = db.execute("SELECT * FROM saves WHERE id=? ORDER BY revision DESC", (args.id,))
        result = []
        for key, rev, saved, payload in rows:
            item = dict(json.loads(payload), id=key, revision=rev, saved=saved)
            if args.mode == "resume":
                report = compare(item)
                item.pop("snapshot")
                return {"checkpoint": item, "verification": report}
            result.append({k: item[k] for k in ("id", "revision", "saved", "project", "task", "state", "next", "hold")})
        if not result and args.mode != "list":
            raise ValueError("未找到该任务或版本")
        return {"items": result}
    finally:
        db.close()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        print(json.dumps(run(cli()), ensure_ascii=False, indent=2))
    except (ValueError, OSError, RuntimeError, KeyError, sqlite3.Error) as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False))
        sys.exit(1)
