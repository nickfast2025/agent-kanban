"""Topic timelines. Only source references and local edits belong on the board."""
from contextlib import closing
import hashlib
import json
import re

import briefs
import project_split
import thread_stats
import workspace


def _id(*parts):
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False).encode()).hexdigest()[:32]


def _stamp(value):
    if type(value) in (float, int):
        return value
    dt = thread_stats.parse_ended_at(value)
    return dt.timestamp() if dt else 0


def _edits(root):
    if not (root/"board.sqlite3").exists():
        return {}
    with closing(workspace.connection(root)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='story_edits'").fetchone():
            return {}
        return {k: (a,b) for k,a,b in db.execute("SELECT id,phase,note FROM story_edits")}


def build(root, data):
    edits = _edits(root)
    reports = data.get("reports", {})
    tables = {tid:{v["index"]:v for v in rep.get("timeline",[]) if v.get("status")=="completed"}
              for tid,rep in reports.items()}
    cards = {c["key"]:c for c in data.get("board",[])}
    topics = {t["key"]:t for t in data.get("topics",[])}
    result = {}
    for key in dict.fromkeys([*cards,*topics]):
        c = cards.get(key,{})
        topic = topics.get(key,{})
        tid = c.get("thread")
        kind = c.get("kind")
        steps = []
        def add(phase, text, thread, indexes, origin, stamp=None, anchor=None):
            if not text:
                return
            last = indexes[-1] if indexes else None
            date = _stamp(stamp) or _stamp(tables.get(thread,{}).get(last,{}).get("ended_at"))
            uid = _id(key, thread, indexes, origin, phase, text)
            if any(s["id"]==uid for s in steps):
                return
            title, note = edits.get(uid, (phase,text))
            steps.append(dict(id=uid, thread=thread, owner=_id(tid) if kind in ("pin","project") else _id(key), indexes=indexes, phase=title, text=note,
                              edited=uid in edits, origin=origin, stamp=date, anchor=anchor))
        if kind=="project":
            for m in (c.get("draft") or {}).get("trail",[]):
                add(m["phase"],m["text"],tid,[m["index"]],"project",m.get("saved"),m.get("anchor"))
        if kind=="pin":
            segments=[]
            rep=reports.get(tid,{})
            for n in sorted(tables.get(tid,{})):
                label=rep.get("activities",{}).get(str(n))
                if not label:
                    continue
                name=rep.get("topicHints",{}).get(str(n))
                text=f"{name} · {label}" if name else label
                if segments and segments[-1][0]==text and segments[-1][1][-1]==n-1 and len(segments[-1][1])<100:
                    segments[-1][1].append(n)
                else:
                    segments.append((text,[n]))
            for text,indexes in segments[-6:]:
                add("讨论",text,tid,indexes,"segment")
        for part in topic.get("parts",[]):
            if kind=="project" and not part.get("id"):
                continue
            ref, indexes = part["thread"],part["indexes"]
            labels = reports.get(ref,{}).get("activities",{})
            names = list(dict.fromkeys(labels[str(n)] for n in indexes if labels.get(str(n))))
            if part.get("id"):
                add("关联讨论"," → ".join(names[:3]) or "待补充摘要",ref,indexes,"linked")
            else:
                add("当时记录",c.get("source") or " → ".join(names[:3]) or "专题关联记录",ref,indexes,"review")
        steps.sort(key=lambda x:(x["stamp"],x["indexes"][0] if x["indexes"] else 0))
        if c.get("done") and (c.get("edited") or not any(s["origin"]=="project" for s in steps)):
            add("手动修订" if c.get("edited") else "阶段结果" if kind=="topic" else "当前进度",
                c["done"],tid,[],"card",c.get("saved"))
        result[key]=steps
    return result


def find(data, key, fields):
    if not isinstance(fields,dict):
        raise ValueError("请选择脉络节点。")
    step=next((s for s in data.get("stories",{}).get(key,[]) if s["id"]==fields.get("id")),None)
    if not step:
        raise ValueError("这段脉络已经变化，请刷新后重试。")
    return step


def revise(root, step, fields):
    reset=fields.get("reset") is True
    if not reset:
        a,b=fields.get("phase"),fields.get("text")
        if not all(isinstance(v,str) and 0<len(v.strip())<=n and not re.search(r"[\x00-\x1f]",v)
                   for v,n in ((a,16),(b,320))):
            raise ValueError("阶段需填 1–16 个字，摘要需填 1–320 个字。")
    with closing(workspace.connection(root, True)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS story_edits (id TEXT PRIMARY KEY, phase TEXT, note TEXT, owner TEXT, source TEXT)")
        if reset:
            db.execute("DELETE FROM story_edits WHERE id=?",(step["id"],))
        else:
            db.execute("INSERT OR REPLACE INTO story_edits VALUES(?,?,?,?,?)",
                       (step["id"],a.strip(),b.strip(),step["owner"],_id(step["thread"])))


def forget(db,thread):
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='story_edits'").fetchone():
        # Referencing a chat from an independent topic does not make it the owner.
        db.execute("DELETE FROM story_edits WHERE owner=?",(_id(thread),))


def _quotes(text):
    # Show verbatim lines, never evaluate markdown. Omit pasted metadata, code and sensitive fields.
    lines=[]
    fenced=False
    block=None
    for line in text.splitlines():
        check=line.strip()
        if check.startswith(("\x60\x60\x60","~~~")):
            fenced=not fenced
            continue
        if fenced or not check:
            continue
        if block:
            if block in check.lower():
                block=None
            continue
        tag=re.match(r"<([\w-]+)(?:\s[^>]*)?>",check)
        if tag:
            end="</"+tag[1].lower()+">"
            if end not in check.lower() and not check.endswith("/>"):
                block=end
            continue
        if len(line)>900 or briefs._PRIVATE.search(line) or check.startswith(("::",">","$","|","# AGENTS.md")):
            continue
        lines.append(line)
    return "\n".join(lines)[:6000]


def source(data,step,fields):
    tid,n=step["thread"],fields.get("index")
    if (type(n) is not int or n not in step["indexes"] or not isinstance(tid,str) or
            tid not in {x.get("id") for x in data.get("recent",[])}):
        raise ValueError("无法核对这条来源，请打开原对话。")
    def excerpt(messages):
        found={}
        for role,index,stamp,msg in messages:
            if index>n:
                break
            if index!=n or role not in (("user","final") if n else ("preview",)):
                continue
            text=_quotes(msg)
            if text and text not in found.setdefault(role,[]):
                found[role].append(text)
        quotes=[]
        for role, rows in found.items():
            text="\n".join(rows)[:6000]
            anchor=step.get("anchor")
            mark=None
            if anchor:
                mark=next((i for i,line in enumerate(text.splitlines())
                           if any(project_split.line_id(s)==anchor
                                  for s in briefs._sentences(project_split.normalize_dots(line)))),None)
            quotes.append({"role":role,"text":text,"mark":mark})
        return quotes
    return {"quotes":project_split.read(tid,excerpt=excerpt)}
