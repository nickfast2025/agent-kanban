"""Non-destructive local links. A conversation title never implies topic membership."""
from contextlib import closing
import secrets
import sqlite3
import workspace
import token_hub
import model_review


def source_report(chat):
    """A manually chosen source supplies topic evidence without pinning its parent."""
    import insights
    _, report=workspace.scan(chat)
    if report:
        report.update(title=chat["title"], insight=insights.analyze(report))
    return report


def restore_sources(root, data):
    if not (root/"board.sqlite3").is_file():
        return False
    try:
        with closing(workspace.connection(root)) as db:
            if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='topic_parts'").fetchone():
                return False
            ids={row[0] for row in db.execute("SELECT DISTINCT thread FROM topic_parts LIMIT 200")}
    except (OSError,sqlite3.Error):
        data["warnings"].append("暂时无法载入已关联的对话。")
        return False
    # An imported snapshot can predate explicitly linked turns. Re-read that
    # conversation on refresh, retaining the snapshot if the log is unavailable.
    needed={tid for tid in ids if tid not in data["reports"] or data["reports"][tid].get("asof")}
    count=0
    for chat in data["recent"]:
        if chat["id"] in needed:
            result=source_report(chat)
            if result:
                data["reports"][chat["id"]]=result
                count+=1
    if count<len(needed):
        data["warnings"].append("部分话题来源暂时不在本机最近列表或无法读取，关联已保留。")
    return bool(count)


def populate(root, data):
    groups = {}
    valid = {tid:{r["index"] for r in rep["timeline"] if r.get("status")=="completed"}
             for tid,rep in data["reports"].items()}
    for c in data["board"]:
        tid = c.get("thread")
        if tid not in valid or c.get("kind") not in ("project","topic"):
            continue
        # A saved comparison window can be unrelated to the evidence for a card.
        indexes = [(c.get("draft") or {}).get("index")] if c["kind"]=="project" else c.get("topicTurns",c.get("turns",[]))
        indexes = sorted(valid[tid].intersection(indexes or []))
        group = groups[c["key"]] = dict(key=c["key"],name=c["task"],parts=[])
        if indexes:
            group["parts"].append(dict(thread=tid,indexes=indexes))
    if (root/"board.sqlite3").is_file():
        with closing(workspace.connection(root)) as db:
            if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='topic_parts'").fetchone():
                for part,key,name,tid,a,b in db.execute("SELECT * FROM topic_parts ORDER BY rowid"):
                    if tid not in valid or not 1<=a<=b<a+100:
                        continue
                    indexes = list(range(a,b+1))
                    if not valid[tid].issuperset(indexes):
                        continue
                    group = groups.setdefault(key,dict(key=key,name=name,parts=[]))
                    group["parts"].append(dict(id=part,thread=tid,indexes=indexes))
    for group in groups.values():
        refs = {(p["thread"],i) for p in group["parts"] for i in p["indexes"]}
        name = group["name"].split(" · ")[0].strip().casefold()
        sources = {tid for tid,_ in refs}
        suggestions = []
        for tid,rep in data["reports"].items():
            for i in sorted(valid[tid],reverse=True):
                if (tid,i) not in refs and rep.get("topicHints",{}).get(str(i),"").casefold()==name:
                    suggestions.append(dict(thread=tid,indexes=[i]))
        suggestions.sort(key=lambda p:p["thread"] in sources)
        group["suggestions"]=suggestions[:3]
        group["count"] = len(refs)
        group["week"] = model_review.weekly(root,data,group["key"],refs) if refs else []
    data["topics"] = sorted(groups.values(),key=lambda g:len({p["thread"] for p in g["parts"]}),reverse=True)
    model_review.topic_feedback(root,data)


def change(root,data,action,key,fields):
    groups = data["topics"]
    if action=="topic_remove":
        if not any(key==p.get("id") for g in groups for p in g["parts"]):
            raise ValueError("该片段没有手动关联。")
        with closing(workspace.connection(root,True)) as db,db:
            db.execute("DELETE FROM topic_parts WHERE id=?",(key,))
        return
    if not isinstance(fields,dict):
        raise ValueError("请选择片段。")
    return add_many(root, data, key, fields.get("name"), [fields])


def add_many(root, data, key, name, parts):
    """Validate the entire selection before writing any links."""
    if not isinstance(parts, list) or not 1 <= len(parts) <= 200:
        raise ValueError("请选择 1 到 200 个片段。")
    groups = data["topics"]
    used = set()
    if key=="new":
        if not token_hub.valid_label(name):
            raise ValueError("主题名请用 1 到 24 个字，可包含空格、点、加号或短横线。")
        if any(g["name"].casefold()==name.casefold() for g in groups):
            raise ValueError("已有同名主题，请选「并入已有主题」。")
        key = "custom:"+secrets.token_hex(12)
    else:
        group = next((g for g in groups if g["key"]==key),None)
        if not group:
            raise ValueError("请重新选择主题。")
        name = group["name"]
        used.update((p["thread"], i) for p in group["parts"] for i in p["indexes"])
    rows, valid = [], {}
    for part in parts:
        if not isinstance(part, dict):
            raise ValueError("请选择片段。")
        tid, a, b = (part.get(k) for k in ("thread", "first", "last"))
        if (not isinstance(tid, str) or tid not in data["reports"] or type(a) is not int or
                type(b) is not int or not 1 <= a <= b < a+100):
            raise ValueError("请选择 1 到 100 个连续轮次。")
        if tid not in valid:
            valid[tid] = {r["index"] for r in data["reports"][tid]["timeline"] if r.get("status") == "completed"}
        span = set(range(a,b+1))
        if not span <= valid[tid]:
            raise ValueError("只可关联已结束的完整轮次，请避开中断或缺失的轮次。")
        refs = {(tid, i) for i in span}
        if used & refs:
            raise ValueError("这个主题已包含其中部分轮次，只需添加新的片段。")
        used.update(refs)
        rows.append((secrets.token_hex(12),key,name,tid,a,b))
    with closing(workspace.connection(root,True)) as db,db:
        db.execute("""CREATE TABLE IF NOT EXISTS topic_parts (
            id TEXT PRIMARY KEY, topic TEXT, name TEXT, thread TEXT, first INTEGER, last INTEGER)""")
        if db.execute("SELECT count(*) FROM topic_parts").fetchone()[0]+len(rows)>200:
            raise ValueError("已达 200 个本机片段，请先移除不需要的关联。")
        db.executemany("INSERT INTO topic_parts VALUES(?,?,?,?,?,?)",rows)
    return key
