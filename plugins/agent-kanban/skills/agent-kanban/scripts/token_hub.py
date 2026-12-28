"""Local Token Manager. Legacy comparison records are kept for offline access only."""
from contextlib import closing
from datetime import datetime, timezone
import json
import re
import sqlite3

import workspace


SOURCES = ("claude", "gemini", "cursor")
MODES = ("save", "balance", "deep")
LEVELS = ("simple", "normal", "hard")


def connect(root, write=False):
    file = root / "tokens.sqlite3"
    if file.is_symlink():
        raise ValueError("用量库不能使用链接文件")
    if write:
        root.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(file.as_uri() + ("?mode=rwc" if write else "?mode=ro"), uri=True)
    if write:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS windows (
              key TEXT PRIMARY KEY, thread TEXT, first INTEGER, last INTEGER, scope TEXT, difficulty TEXT);
            CREATE TABLE IF NOT EXISTS imports (key TEXT PRIMARY KEY, source TEXT, saved TEXT, records TEXT);
            CREATE TABLE IF NOT EXISTS overrides (kind TEXT PRIMARY KEY, mode TEXT);
            CREATE TABLE IF NOT EXISTS strategies (kind TEXT PRIMARY KEY, model TEXT, effort TEXT);
            CREATE TABLE IF NOT EXISTS model_feedback (
              sample TEXT PRIMARY KEY, outcome TEXT NOT NULL, cause TEXT, saved TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS effort_feedback (
              config TEXT PRIMARY KEY, vote TEXT NOT NULL, saved TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS shift_reasons (
              sample TEXT PRIMARY KEY, reason TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS instant_pairs (
              id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, reference TEXT NOT NULL,
              saved TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(owner,reference,snapshot));
        """)
    return db


def _count(n):
    if type(n) is not int or not 0 <= n <= 10**13:
        raise ValueError("用量数据缺失或无效")
    return n


def projected(fields):
    """Keep provider-native columns. No inferred totals, implicit zeroes or dialogue text."""
    if not isinstance(fields, dict) or fields.get("source") not in SOURCES:
        raise ValueError("请选择受支持的来源")
    rows = fields.get("rows")
    if not isinstance(rows,list) or not 1 <= len(rows) <= 24:
        raise ValueError("每个文件需要 1 至 24 组模型用量")
    records = []
    for row in rows:
        if not isinstance(row,dict):
            raise ValueError("请检查用量字段")
        model = row.get("model")
        if model is not None:
            if not isinstance(model, str) or len(model) > 110:
                raise ValueError("无法识别模型标识")
            # Check the bare label to keep a context suffix from masking sensitive text.
            base = model[:-4] if fields["source"] == "claude" and model.endswith(("[1m]", "[1M]")) else model
            if not re.fullmatch(r"[A-Za-z0-9_.:/@+-]+", base) or re.search(
                r"^(?:sk-|gh[pousr]_|github_pat_|AIza|AKIA|Bearer[.:]|eyJ|__proto__$|constructor$|prototype$)"
                r"|://|@[^/]+\.[a-z]{2,}$"
                r"|(?:^|[._:-])(?:api[_-]?key|password|secret|credential|access[_-]?token)(?:[._:-]|$)",
                base, re.IGNORECASE,
            ):
                raise ValueError("无法识别模型标识")
        record = dict(model=model, inputs=_count(row.get("inputs")), output=_count(row.get("output")))
        for field in ("cached","write","thoughts","total"):
            record[field] = _count(row[field]) if row.get(field) is not None else None
        records.append(record)
    return records


def set_window(root, card, summary, fields):
    if not isinstance(fields, dict) or not summary or not card.get("thread"):
        raise ValueError("先为这条对话读取用量")
    scope = fields.get("scope")
    first, last = fields.get("first"), fields.get("last")
    if (not isinstance(scope,str) or not 1 <= len(scope.strip()) <= 64 or not scope.isprintable()
            or fields.get("difficulty") not in LEVELS):
        raise ValueError("请填写同类任务的验收标准和难度")
    if type(first) is not int or type(last) is not int or not 1 <= first <= last <= summary["turns"] or last-first >= 100:
        raise ValueError("请选择 1 至 100 个连续的已完成轮次")
    trial = {"turns": list(range(first, last+1))}
    workspace.measured_turns(trial, summary)
    if not trial.get("readings"):
        raise ValueError("所选区间含未结束、中断或用量缺失的轮次，不能比较")
    with closing(connect(root, True)) as db, db:
        db.execute("INSERT OR REPLACE INTO windows VALUES (?,?,?,?,?,?)",
                   (card["key"], card["thread"], first, last, scope.strip(), fields["difficulty"]))


def valid_label(name):
    return (isinstance(name,str) and re.fullmatch(r"[\w\u4e00-\u9fff][\w\u4e00-\u9fff +.-]{0,23}",name)
            and name==name.strip() and name.casefold() not in ("__proto__","constructor","prototype")
            and not name.lower().startswith(("sk-","ghp_","github_pat_","akia","aiza")))


def _pair_side(data,card,bounds):
    """Rebuild a side from the selected local report, never from client counters."""
    if not isinstance(bounds,dict) or not card or not card.get("thread"):
        raise ValueError("请选择有轮次记录的事项。")
    a,b=bounds.get("first"),bounds.get("last")
    report=data["reports"].get(card["thread"])
    if (not report or type(a) is not int or type(b) is not int
            or not 1<=a<=b<=report["turns"] or b-a>=100):
        raise ValueError("每组请选择 1 至 100 个连续轮次。")
    sample={"turns":list(range(a,b+1))}
    workspace.measured_turns(sample,report)
    rows=sample.get("readings")
    if not rows:
        raise ValueError("所选范围含中断、未结束或读数不完整的轮次。")
    totals={k:sum(r[k] for r in rows) for k in ("input","cached","output","fresh")}
    if (max(totals.values())>2**53-1 or type(bounds.get("expected")) is not int
            or bounds["expected"]!=totals["fresh"]):
        raise ValueError("读数已变化，请更新轮次后核对。")
    configs=sorted({r["model"]+(" · "+r["effort"] if r.get("effort") else "") for r in rows})
    return dict(first=a,last=b,configs=configs,**totals)


def pair_history(root,data):
    if not (root/"tokens.sqlite3").is_file():
        return []
    keys={c["key"] for c in data["board"]}
    result=[]
    with closing(connect(root)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='instant_pairs'").fetchone():
            return []
        for uid,owner,ref,saved,body in db.execute(
                "SELECT id,owner,reference,saved,snapshot FROM instant_pairs ORDER BY id DESC"):
            if owner in keys and ref in keys:
                result.append(dict(id=uid,owner=owner,reference=ref,saved=saved,**json.loads(body)))
    return result


def change_pair(root,data,action,key,fields):
    cards={c["key"]:c for c in data["board"]}
    if key not in cards or not isinstance(fields,dict):
        raise ValueError("请选择看板内的事项。")
    if action=="remove_pair":
        uid=fields.get("id")
        if type(uid) is not int or not any(p["id"]==uid and p["owner"]==key for p in data.get("pairs",[])):
            raise ValueError("找不到这条对比。")
        with closing(connect(root,True)) as db,db:
            db.execute("DELETE FROM instant_pairs WHERE id=? AND owner=?",(uid,key))
        return
    ref=fields.get("reference")
    if action!="save_pair" or not isinstance(ref,str) or ref not in cards:
        raise ValueError("请选择有效的参照任务。")
    left=_pair_side(data,cards[ref],fields.get("left"))
    right=_pair_side(data,cards[key],fields.get("right"))
    same=cards[ref]["thread"]==cards[key]["thread"]
    if same and (left["first"],left["last"])==(right["first"],right["last"]):
        raise ValueError("两组是同一段记录，请更换参照。")
    snapshot=json.dumps(dict(left=left,right=right,same=same),sort_keys=True,separators=(",",":"))
    with closing(connect(root,True)) as db,db:
        db.execute("INSERT OR IGNORE INTO instant_pairs(owner,reference,saved,snapshot) VALUES(?,?,?,?)",
                   (key,ref,datetime.now(timezone.utc).isoformat(),snapshot))


def strategies(root):
    if not (root/"tokens.sqlite3").is_file():
        return {}
    with closing(connect(root)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='strategies'").fetchone():
            return {}
        return {k:dict(model=m,effort=e) for k,m,e in db.execute("SELECT * FROM strategies") if valid_label(k)}


def change(root, data, action, key, fields):
    import ratings
    if action in ("strategy","add_kind","remove_kind"):
        if not valid_label(key):
            raise ValueError("类型名称限 1–24 个字，请使用文字或数字开头。")
        with closing(connect(root,True)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            kinds=set(ratings.DEFAULTS)|{r[0] for r in db.execute("SELECT kind FROM strategies")}
            if action=="add_kind":
                if key.replace(" ","").casefold() in {k.replace(" ","").casefold() for k in kinds}:
                    raise ValueError("已有这个任务类型。")
                db.execute("INSERT INTO strategies VALUES(?, 'auto','auto')",(key,))
                return
            if key not in kinds:
                raise ValueError("任务类型已变化，请刷新。")
            if action=="remove_kind":
                if key in ratings.DEFAULTS:
                    raise ValueError("内置类型不能删除。")
                db.execute("DELETE FROM strategies WHERE kind=?",(key,))
                db.execute("DELETE FROM overrides WHERE kind=?",(key,))
                return
            if (not isinstance(fields,dict) or fields.get("mode") not in (*MODES,"auto")
                    or fields.get("model") not in ("auto","pro","lite","standard","flash")
                    or fields.get("effort") not in ("auto","low","medium","high","xhigh","ultra")):
                raise ValueError("请选择有效的偏好。")
            db.execute("INSERT OR REPLACE INTO strategies VALUES(?,?,?)",(key,fields["model"],fields["effort"]))
            if fields["mode"]=="auto":
                db.execute("DELETE FROM overrides WHERE kind=?",(key,))
            else:
                db.execute("INSERT OR REPLACE INTO overrides VALUES(?,?)",(key,fields["mode"]))
        return
    cards = {card["key"]: card for card in data["board"]}
    if action in ("rate", "window", "forget_window") and key not in cards:
        raise ValueError("请选择有效的卡片")
    if action == "rate":
        if not isinstance(fields, str) or fields not in ("ok","miss","less","fail","clear"):
            raise ValueError("无效的反馈")
        ratings.set_vote(root, data, key, fields)
        return
    if action == "window":
        card = cards[key]
        set_window(root, card, data["reports"].get(card.get("thread")), fields)
        return
    if action == "override":
        kinds = {r["kind"] for r in data["ratings"]["cards"].values()}
        if key not in kinds or fields not in (*MODES,"auto"):
            raise ValueError("未知的类型或工作模式")
        with closing(connect(root, True)) as db, db:
            if fields == "auto":
                db.execute("DELETE FROM overrides WHERE kind=?", (key,))
            else:
                db.execute("INSERT OR REPLACE INTO overrides VALUES (?,?)", (key, fields))
        return
    if action == "forget_window":
        with closing(connect(root, True)) as db, db:
            db.execute("DELETE FROM windows WHERE key=?", (key,))
        return
    if action not in ("import","remove_import") or not re.fullmatch(r"[a-f0-9]{64}",key):
        raise ValueError("无效的用量文件")
    if action == "import":
        records = projected(fields)
        with closing(connect(root, True)) as db, db:
            changed = db.execute("INSERT OR IGNORE INTO imports VALUES (?,?,?,?)",
                (key,fields["source"],datetime.now(timezone.utc).isoformat(),json.dumps(records)))
            if not changed.rowcount:
                raise ValueError("已导入同一文件，没有重复记录")
    else:
        with closing(connect(root, True)) as db, db:
            db.execute("DELETE FROM imports WHERE key=?", (key,))


def preferences(root, *, include_legacy=True):
    if not (root/"tokens.sqlite3").is_file():
        return {}, [], {}
    with closing(connect(root)) as db:
        windows = {k:dict(thread=t,first=a,last=b,scope=s,difficulty=d)
                   for k,t,a,b,s,d in db.execute("SELECT * FROM windows")} if include_legacy else {}
        records = [dict(key=k,source=s,saved=dt,rows=json.loads(payload))
                   for k,s,dt,payload in db.execute("SELECT * FROM imports ORDER BY saved DESC LIMIT 30")]
        overrides = dict(db.execute("SELECT kind,mode FROM overrides"))
        return windows, records, overrides


def enrich(root,data):
    import periods
    import ratings
    import task_intent
    data.update(periods=periods.summarize(data["reports"]), imports=[], overrides={},
                ratings={"cards": {}, "preferences": [], "history": []})
    try:
        _, records, overrides = preferences(root, include_legacy=False)
        data.update(imports=records,overrides=overrides,strategies=strategies(root))
        if data.get("live"):
            data["intentRules"] = task_intent.rules(data["strategies"])
        data["ratings"] = ratings.build(root,data, compare=False)
    except (OSError, sqlite3.Error, ValueError):
        data["warnings"].append("Token 管家的本地记录暂不可读")
