"""Local work cards. Only explicit pins grant access to a conversation's last exchange."""
from contextlib import closing
from datetime import datetime, timezone
import json
import re
import sqlite3

import insights


LIMIT = 12
UUID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
KEY = re.compile(r"(?:topic|pin|task|project):[\w.-]{1,80}")
STATES = ("active", "waiting", "done", "unknown")


def connection(root, write=False):
    file = root / "board.sqlite3"
    if file.is_symlink():
        raise ValueError("不能使用链接文件作为看板库")
    if write:
        root.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(file.as_uri() + ("?mode=rwc" if write else "?mode=ro"), uri=True)
    if write:
        db.execute("CREATE TABLE IF NOT EXISTS pins (id TEXT PRIMARY KEY, stamp TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS edits (key TEXT PRIMARY KEY, data TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS splits (thread TEXT PRIMARY KEY, names TEXT NOT NULL)")
    return db


def preferences(root):
    if not (root / "board.sqlite3").exists():
        return [], {}
    with closing(connection(root)) as db:
        pins = [r[0] for r in db.execute("SELECT id FROM pins ORDER BY stamp DESC LIMIT ?", (LIMIT,))]
        edits = {k: json.loads(v) for k, v in db.execute("SELECT key,data FROM edits")}
        return pins, edits


def split_groups(root):
    if not (root/"board.sqlite3").is_file():
        return {}
    with closing(connection(root)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='splits'").fetchone():
            return {}
        return {k:json.loads(v) for k,v in db.execute("SELECT thread,names FROM splits")}


def choose_projects(root,thread,names,candidates):
    import project_split
    if (not isinstance(names,list) or len(names)>project_split.MAX_PROJECTS
            or not all(isinstance(n,str) and n in candidates for n in names)
            or len(set(names))!=len(names)):
        raise ValueError("请从已核对的项目中选择，最多同时显示 12 张卡片。")
    with closing(connection(root,True)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if not UUID.fullmatch(thread) or not db.execute("SELECT 1 FROM pins WHERE id=?",(thread,)).fetchone():
            raise ValueError("只能拆分已关注的对话。")
        if names:
            db.execute("INSERT OR REPLACE INTO splits VALUES(?,?)",(thread,json.dumps(names)))
        else:
            db.execute("DELETE FROM splits WHERE thread=?",(thread,))


def change(root, action, key, fields=None):
    if not isinstance(key, str) or not KEY.fullmatch(key):
        raise ValueError("无效卡片")
    now = datetime.now(timezone.utc).isoformat(timespec="microseconds")
    kind, value = key.split(":", 1)
    if action in ("pin", "unpin") and (kind != "pin" or not UUID.fullmatch(value)):
        raise ValueError("无效对话编号")
    if action == "edit":
        item = {}
        if not isinstance(fields, dict) or fields.get("state") not in STATES[:3]:
            raise ValueError("请先确认进度状态")
        for name, limit in (("task", 120), ("done", 250), ("next", 250)):
            text = fields.get(name)
            if not isinstance(text, str) or len(text) > limit or re.search(r"[\x00-\x1f\x7f]", text):
                raise ValueError("卡片内容过长或含有换行")
            item[name] = text.strip()
        if not item["task"] or not (item["done"] or item["next"]):
            raise ValueError("请填写标题和进度或下一步")
        item.update(state=fields["state"], saved=now)
    with closing(connection(root, True)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if action == "pin":
            if not db.execute("SELECT 1 FROM pins WHERE id=?", (value,)).fetchone():
                if db.execute("SELECT COUNT(*) FROM pins").fetchone()[0] >= LIMIT:
                    raise ValueError("最多同时关注 12 条对话，请先移出一条")
                db.execute("INSERT INTO pins VALUES (?,?)", (value, now))
        elif action in ("unpin", "reset"):
            if action == "unpin":
                import story
                story.forget(db,value)
                db.execute("DELETE FROM pins WHERE id=?", (value,))
                db.execute("DELETE FROM splits WHERE thread=?", (value,))
                db.execute("DELETE FROM edits WHERE key LIKE ?", ("project:"+value+".%",))
            db.execute("DELETE FROM edits WHERE key=?", (key,))
        elif action == "edit":
            db.execute("INSERT OR REPLACE INTO edits VALUES (?,?)", (key, json.dumps(item, ensure_ascii=False)))
        else:
            raise ValueError("不支持的操作")


def topics(root):
    """Optional, local review notes. These labels never trigger transcript access."""
    file = root / "board-review.json"
    if not file.is_file():
        return []
    if file.is_symlink() or file.stat().st_size > 64000:
        raise ValueError("专题文件不可读")
    rows = json.loads(file.read_text(encoding="utf-8-sig"))
    if not isinstance(rows, list) or len(rows) > 50:
        raise ValueError("专题格式有误")
    result, seen = [], set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("无效专题")
        card = {}
        for name in ("task","done","next","source","thread","checkpoint","tag","saved","state","id","tip"):
            value = row.get(name, "")
            if not isinstance(value, str) or len(value) > 300:
                raise ValueError("专题文本格式错误")
            card[name] = value
        key = "topic:" + card.pop("id")
        if (not KEY.fullmatch(key) or key in seen or not card["task"] or card["state"] not in STATES
                or not UUID.fullmatch(card["thread"])):
            raise ValueError("专题标识错误")
        turns = row.get("turns", [])
        if not isinstance(turns, list) or len(turns)>100 or any(type(t) is not int or t < 1 for t in turns):
            raise ValueError("无效轮次")
        seen.add(key)
        result.append(dict(card, key=key, kind="topic", turns=sorted(set(turns))))
    return result


def measured_turns(card, summary):
    selected = set(card["turns"])
    if not selected:
        return
    rows = [t for t in summary["timeline"] if t["index"] in selected]
    if len(rows) != len(selected) or {row["index"] for row in rows} != selected:
        return
    measured = []
    for t in rows:
        record = insights.analyze({"timeline": [t], "turns": 1, "usage": {}}).get("latest")
        if not record:
            return
        measured.append(record)
    card["readings"] = measured


def prior_report(root, cards, recent):
    """Use an existing local usage snapshot only for a topic in the current account."""
    file = root / "board-usage.json"
    if file.is_symlink() or not file.is_file() or file.stat().st_size > 250000:
        return None
    obj = json.loads(file.read_text(encoding="utf-8-sig"))
    if not isinstance(obj, dict):
        return None
    key = obj.get("thread")
    if not isinstance(key, str) or key not in recent or not any(c["thread"] == key for c in cards):
        return None
    data = obj.get("report")
    if not isinstance(data, dict) or not isinstance(data.get("usage"), dict):
        return None
    for group in ("timeline", "models"):
        values = data.get(group)
        if not isinstance(values, list) or not all(isinstance(t,dict) for t in values):
            return None
    if not isinstance(data.get("warnings"),list) or not isinstance(obj.get("time"),str):
        return None
    if any(type(t.get("index")) is not int or not isinstance(t.get("model"), (str, type(None)))
           or not isinstance(t.get("effort"), (str, type(None))) for t in data["timeline"]):
        return None
    if type(data.get("turns")) is not int or any(type(m.get("turns")) is not int for m in data["models"]):
        return None
    data["asof"] = obj["time"]
    return key, data


def scan(chat, *, split=False):
    import briefs
    import thread_stats
    draft, report = {}, None
    try:
        report = thread_stats.summarize(chat["id"])
    except (ValueError, RuntimeError, OSError):
        pass
    try:
        draft = briefs.summarize(chat["id"],activity_report=None if split else report) or {}
    except (ValueError, RuntimeError, OSError):
        pass
    return draft, report


def enrich(data, root, current=None, workspace=False):
    recent = {r["id"]: r for r in data["recent"]}
    saved = {t["id"]: t for t in data["items"]}
    cards, pins, edits, groups = [], [], {}, {}
    data.update(board=cards, pins=pins, reports={}, current=current, workspace=workspace)
    if current and data["thread"]:
        data["reports"][current] = data["thread"]
    if workspace:
        try:
            cards.extend(topics(root))
            prior = prior_report(root, cards, recent)
            if prior:
                data["reports"].setdefault(*prior)
        except (ValueError, OSError, RecursionError):
            data["warnings"].append("专题卡片暂不可读，仍可查看断点")
        try:
            pins, edits = preferences(root)
            data["pins"] = pins
            groups = split_groups(root)
        except (ValueError, OSError, sqlite3.Error):
            data["warnings"].append("看板设置暂不可读，未提取关注对话")
    linked = {c["checkpoint"] for c in cards}
    for thread in pins:
        if not isinstance(thread, str) or not UUID.fullmatch(thread):
            continue
        r = recent.get(thread)
        if r:
            draft, report = scan(r,split=True) if groups.get(thread) else scan(r)
            if report:
                data["reports"][thread] = report
            if not draft:
                if report is None:
                    draft = dict(summary="本次未能读取对话进度", evidence="进度和用量均未取得，请刷新后重试")
                else:
                    draft = dict(summary="最近记录中没有可用的进度草稿", evidence="已读取用量，未取得可提炼的文字")
        else:
            draft = dict(summary="当前列表中找不到这条对话", evidence="未读取原对话，请核对账号和最近列表")
        note = (r or {}).get("progress") or {}
        state = note.get("state") or draft.get("state") or "unknown"
        card = dict(key="pin:"+thread, thread=thread, kind="pin", task=(r or {}).get("title","对话暂不在最近列表"),
                    saved=(r or {}).get("updated"), state=state if state in STATES else "unknown",
                    done=note.get("note") or draft.get("summary") or "暂无可提炼的进度",
                    next="" if note else draft.get("next",""),
                    source="手动便签" if note else draft.get("evidence") or "未提取到可用信息",
                    draft=draft)
        names=groups.get(thread)
        if names and r:
            import project_split
            if (isinstance(names,list) and len(names)<=project_split.MAX_PROJECTS
                    and all(isinstance(n,str) and 1<=len(n)<=40 for n in names)):
                card["projects"]=names
                try:
                    result=project_split.read(thread)
                    if thread in data["reports"]:
                        data["reports"][thread]["activities"]=result.get("activities",{})
                        data["reports"][thread]["topicHints"]=result.get("topicHints",{})
                        data["reports"][thread]["assessmentHints"]=result.get("hints",{})
                except ValueError:
                    result=dict(items=[],partial=True)
                    data["warnings"].append("项目拆分暂时无法更新，已保留你的选择和修订。")
                cards.extend(project_split.expand(card,names,result))
        cards.append(card)
    cards.sort(key=lambda c:c["kind"]!="project")
    for key, t in saved.items():
        if key not in linked:
            cards.append(dict(key="task:"+key, task=t["task"], done=t["done"], next=t["next"],
                              kind="task", thread=t.get("thread"), state=t["state"], saved=t["saved"],
                              checkpoint=key, source="手动断点 · 第 %d 版" % t["revision"]))
    for thread, summary in data["reports"].items():
        summary["insight"] = insights.analyze(summary)
        summary["title"] = recent.get(thread, {}).get("title","所选对话")
    for card in cards:
        summary = data["reports"].get(card.get("thread"))
        if summary and card["kind"]=="topic":
            measured_turns(card, summary)
        if card.get("checkpoint") not in saved:
            card.pop("checkpoint", None)
        if card["key"] in edits:
            card.update(edits[card["key"]], edited=True)
    data["thread"] = None  # No duplicate timelines in the exported panel.
