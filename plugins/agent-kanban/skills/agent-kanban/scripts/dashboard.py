"""Render a bounded, offline dashboard. All persistent stores are read-only."""
import base64
from contextlib import closing
from datetime import datetime
import json
import os
from pathlib import Path
import re
import sqlite3
from statistics import median
import tempfile

import handoff


def by_cohort(runs):
    """Only attribute outcomes for tasks with exactly one reported model."""
    groups = {}
    for run in runs:
        models = run["models"]
        if (len(models) != 1 or not models[0]["model"] or not run["kind"]
                or not run["difficulty"] or not run["outcome"] or not run["attempts"]):
            continue
        key = (run["kind"], run["difficulty"], models[0]["model"])
        g = groups.setdefault(key, {"kind": key[0], "difficulty": key[1], "model": key[2],
                                    "passed": 0, "failed": 0, "partial": 0, "count": 0, "samples": []})
        g["count"] += 1
        g[run["outcome"]] += 1
        if run["outcome"] == "passed" and run["total_tokens"] is not None:
            g["samples"].append(run["total_tokens"])
    for group in groups.values():
        samples = group.pop("samples")
        group["measured"] = len(samples)
        group["median"] = median(samples) if samples else None
    return [groups[key] for key in sorted(groups)]


def checkpoints(path, check):
    if not path.exists():
        if check:
            raise ValueError("没有可以核对的断点")
        return [], []
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("BEGIN")
        items = []
        rows = db.execute("""SELECT id, revision, saved, data FROM saves JOIN
            (SELECT id, MAX(revision) AS revision FROM saves GROUP BY id)
            USING(id,revision) ORDER BY saved DESC""")
        for key, rev, when, payload in rows:
            item = json.loads(payload)
            if not re.fullmatch(r"[\w.-]{1,80}", key):
                raise ValueError("存在无效的断点编号")
            report = handoff.compare(item) if key == check else None
            card = {k: item[k] for k in ("task", "state", "next", "hold", "checks", "done")}
            card.update(id=key, revision=rev, saved=when, files=len(item["snapshot"]["files"]), thread=item.get("thread"),
                        folder=Path(item["project"]).name, verification=report)
            items.append(card)
        if check and not any(item["id"] == check for item in items):
            raise ValueError("需要核对的断点不存在")
        history = []
        for key, rev, when, payload in db.execute("SELECT * FROM saves ORDER BY saved DESC LIMIT 40"):
            old = json.loads(payload)
            history.append(dict(id=key, revision=rev, saved=when, task=old["task"], done=old["done"], state=old["state"],thread=old.get("thread")))
    return items, history


def collect(path, check=None, thread=None, recent_count=0):
    import metrics
    import autosave
    items, history = checkpoints(path, check)
    result = {"items": items, "history": history, "warnings": [], "thread": None, "recent": [],
              "generated": datetime.now().astimezone().isoformat(timespec="seconds")}
    try:
        measured = metrics.report()
        result["usage"] = measured["items"]
        result["runs"] = measured["runs"][:40]
    except (sqlite3.Error, OSError, ValueError):
        result.update(usage=[], runs=[])
        result["warnings"].append("模型记录暂不可读")
    try:
        result["autosave"] = [{k: row.get(k) for k in ("id", "enabled", "revision", "count", "last_saved")}
                              for row in autosave.status()["items"]]
    except (sqlite3.Error, OSError, ValueError):
        result["autosave"] = []
        result["warnings"].append("自动保存状态暂不可读")
    if recent_count:
        import recent
        import progress
        if not 1 <= recent_count <= 500:
            raise ValueError("近期对话数量范围是 1 到 500")
        try:
            result["recent"] = recent.list_chats(recent_count)
        except (ValueError, OSError, RuntimeError):
            result["codexProblem"] = "unreadable" if recent.codex_executable() else "missing"
            result["warnings"].append("近期对话暂不可读，保留本地断点")
        try:
            notes = progress.notes()
            for chat in result["recent"]:
                if chat["id"] in notes:
                    chat["progress"] = notes[chat["id"]]
        except (OSError, sqlite3.Error, ValueError):
            result["warnings"].append("对话进度暂不可读")
    if thread:
        import thread_stats
        try:
            result["thread"] = thread_stats.summarize(thread)
        except (ValueError, OSError, RuntimeError):
            result["warnings"].append("未能取得指定对话的统计，未估算用量")
    return result


def render(payload, inline=False):
    template = Path(__file__).resolve().parents[1] / "assets" / "panel.html"
    assets = template.parent
    def bundle(names):
        return "\n".join((assets / name).read_text(encoding="utf-8") for name in names)

    styles = ("base.css", "token-panel.css", "multi.css", "checkup.css", "story.css",
              "intent.css", "library.css", "guide.css", "review.css", "shift.css", "lite.css")
    modules = ["core.js", "language.js", "api.js", "metrics.js", "token-panel.js", "multi.js",
               "checkup.js", "intent.js", "topics.js", "story.js", "library.js",
               "cards.js", "shift-data.js", "shift.js", "review.js", "guide.js", "discovery.js", "lite.js", "app.js", "tour.js", "hints.js"]
    if not inline:
        if payload.get("demo"):
            modules[modules.index("api.js")]="demo.js"
            modules[modules.index("multi.js")]="demo-tools.js"
        else:
            modules.insert(1, "provider-reader.js")
    text = template.read_text(encoding="utf-8")
    text = text.replace("/*STYLES*/", bundle(styles)).replace("/*APP*/", bundle(modules))
    if payload.get("demo"):
        text = re.sub(r"/\*HOST_ONLY\*/.*?/\*END_HOST\*/", "", text, flags=re.S)
    encoded = base64.b64encode(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()).decode("ascii")
    text = text.replace("<!--AH_DATA-->", encoded).replace("/*AH_MODE*/false", "true" if inline else "false")
    if inline:
        return re.sub(r"/\*LOCAL_ONLY\*/.*?/\*END_LOCAL\*/", "", text, flags=re.S)
    return ('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            '<meta name="color-scheme" content="light dark">'
            '<title>AI 任务看板 · Agent Kanban</title><style>body{margin:0;background:light-dark(#f2f5f4,#101111);'
            'padding:clamp(8px,3vw,40px)}main{max-width:1024px;margin:auto}button{cursor:pointer}</style></head>'
            '<body><main>' + text + '</main></body></html>')


def publish(target, content):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.is_symlink():
        raise ValueError("输出位置不能是符号链接")
    if target.exists():
        with target.open(encoding="utf-8") as source:
            if 'id="ah-workbench-02"' not in source.read(1024):
                raise ValueError("输出位置已有同名的其他文件")
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=target.parent, delete=False) as out:
        temp = Path(out.name)
        out.write(content)
    try:
        os.replace(temp, target)
    finally:
        temp.unlink(missing_ok=True)


def annotate_turns(thread, notes):
    """Use only caller-supplied context for this snapshot. Never infer a pass."""
    if not notes:
        return
    timeline = {str(row["index"]): row for row in (thread or {}).get("timeline", [])}
    for index, note in notes:
        if index not in timeline or "note" in timeline[index] or len(note) > 120:
            raise ValueError("请核对对话和轮次，每轮最多一条 120 字以内的复盘说明")
        timeline[index]["note"] = note


def prepare(path, args):
    import model_review
    import workspace
    import token_hub
    import linked_tasks
    data = collect(path, args.check, args.thread, args.recent)
    annotate_turns(data["thread"], args.turn_note)
    data["view"] = args.view
    if args.live:
        data["live"] = True
    workspace.enrich(data, path.parent, args.thread, args.workspace or args.live)
    token_hub.enrich(path.parent, data)
    model_review.populate(path.parent,data)
    linked_tasks.populate(path.parent, data, args.live)
    return data


def build(path, args):
    data = prepare(path, args)
    target = path.parent / "agent-kanban-panel.html"
    publish(target, render(data))
    output = {"file": str(target), "tasks": len(data["board"]), "history": len(data["history"]),
              "warnings": list(data["warnings"]), "time": data["generated"]}
    if args.inline:
        content = render(data, True)
        if len(content.encode("utf-8")) < 990000:
            dest = args.inline.expanduser().resolve() / ("agent-kanban-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f") + ".html")
            publish(dest, content)
            output["inline"] = str(dest)
        else:
            output["warnings"].append("数据量较大，请用本机面板查看")
    if args.open:
        import webbrowser
        output["opened"] = webbrowser.open(target.as_uri())
    return output
