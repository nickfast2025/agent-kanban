"""Local card feedback. Work strategies are suggestions, never model settings."""
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import sqlite3
from statistics import median


ACCEPTED = ("ok", "less")
MODES = ("save", "balance", "deep")
DEFAULTS = {
    "PR刷新": ("save", "先看新增评审和检查变化，有异常再展开。"),
    "备份": ("save", "列出变更和备份位置，抽查能否恢复。"),
    "资料整理": ("save", "先给关键结论和出处，需要时再展开。"),
    "调试": ("deep", "先复现问题，再验证修复和回归风险。"),
    "开发": ("balance", "先做最小改动，再运行相关测试。"),
    "评测": ("balance", "按任务要求逐项核验，标出未通过的部分。"),
    "方案分析": ("balance", "先比较关键选项，再深入核对分歧。"),
    "其他": ("balance", "先明确要交付什么，再决定检查到哪一步。"),
}
SCHEMA = """CREATE TABLE IF NOT EXISTS ratings(
    seq INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, sample TEXT NOT NULL,
    version TEXT NOT NULL, kind TEXT NOT NULL, mode TEXT NOT NULL, vote TEXT NOT NULL,
    fresh INTEGER, cohort TEXT, thread TEXT, turns TEXT NOT NULL, task_time REAL,
    saved TEXT NOT NULL, accepted TEXT, UNIQUE(key,sample))"""


def _kind(card):
    text = str(card.get("tag") or "") + " " + str(card.get("task") or "")
    text = text.lower()
    if re.search(r"调试|修复|排查|报错|故障|冲突|排障|bug|debug", text):
        return "调试"
    if re.search(r"备份|归档|backup", text):
        return "备份"
    if (re.search(r"\bpr\b|[\u4e00-\u9fff]pr|pr[\u4e00-\u9fff]|pull request|合并请求|维护者", text)
            and re.search(r"刷新|进度|更新|查看|核对|回复|跟进|状态|评审|检查|review|status", text)):
        return "PR刷新"
    if re.search(r"评测|测算|跑分|基准|benchmark|对照实验", text):
        return "评测"
    if re.search(r"开发|实现|编程|重构|代码|迭代|插件|功能|编写|构建|看板.*v\d+\.\d+", text):
        return "开发"
    if re.search(r"总结|整理|摘要|汇总|文档|速查|翻译", text):
        return "资料整理"
    if re.search(r"分析|方案|架构|调研|比较|对比|选型", text):
        return "方案分析"
    return "其他"


def _digest(*parts):
    return hashlib.sha256(json.dumps(parts, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _time(value):
    if type(value) in (int, float) and 0 < value < 10**14:
        return value / 1000 if value >= 10**11 else value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
        except (ValueError, OSError, OverflowError):
            pass
    return None


def _measurement(card, report):
    # Never use a whole conversation's cumulative figures for an individual card.
    readings = card.get("readings")
    if not isinstance(readings, list) or not readings:
        return None, None, []
    timeline = {r["index"]: r for r in report.get("timeline", []) if isinstance(r, dict) and "index" in r}
    parts, models, seen = [], set(), set()
    for row in readings:
        if not isinstance(row, dict):
            return None, None, []
        index, fresh = row.get("index"), row.get("fresh")
        if (type(index) is not int or index < 1 or index in seen or type(fresh) is not int
                or fresh < 0 or row.get("status", "completed") != "completed"):
            return None, None, []
        seen.add(index)
        source = timeline.get(index, {})
        model = row.get("model") or source.get("model")
        if (not isinstance(model, str) or not model.strip() or model in ("mixed", "unknown")
                or source.get("model", model) != model or source.get("status", "completed") != "completed"):
            model = None
        models.add(model)
        parts.append((index, model, fresh, row.get("input"), row.get("output"), row.get("cached")))
    if card.get("turns") and seen != set(card["turns"]):
        return None, None, []
    fresh = sum(part[2] for part in parts)
    if fresh >= 2**63:
        return None, None, []
    return fresh, next(iter(models)) if len(models) == 1 else None, sorted(parts)


def _identity(card, reports):
    key, kind = card["key"], _kind(card)
    thread = card.get("thread") or None
    fresh, model, parts = _measurement(card, reports.get(thread) or {})
    turns = [part[0] for part in parts] or sorted(set(card.get("turns") or []))
    # A title refresh or a later unrelated exchange must not move an evaluated sample.
    marker = turns or [card.get("revision"), card.get("saved")]
    sample = _digest(key, thread, marker)
    scope = card["scope"].strip() if isinstance(card.get("scope"), str) else ""
    difficulty = card.get("difficulty")
    cohort = None
    if model and scope and difficulty in ("simple", "normal", "hard"):
        cohort = _digest(kind, model, difficulty, scope)
    return dict(key=key, kind=kind, fresh=fresh, sample=sample,
                version=_digest(sample, parts, scope, difficulty, kind),
                thread=_digest(thread) if thread else None, turns=turns, cohort=cohort,
                task_time=_time(card.get("saved")))


def _recommend(kind, rows):
    mode, reason = DEFAULTS[kind]
    if rows:
        last = rows[0]
        mode = last["mode"]
        if last["vote"] == "miss":
            mode = MODES[min(2, MODES.index(mode) + 1)]
            reason = "上次反馈有遗漏，下次逐项核对验收条件。"
        elif last["vote"] == "less":
            mode = MODES[max(0, MODES.index(mode) - 1)]
            reason = "上次已验收且希望更省，下次缩短输出，保留必要检查。"
        elif last["vote"] == "fail":
            reason = "上次未解决，先查明卡点，再决定是否加深检查。"
        else:
            reason = "上次反馈刚好，下次先沿用同样的工作方式。"
    return dict(kind=kind, mode=mode, reason=reason, n=len(rows))


def _rows(db):
    return [dict(r, turns=json.loads(r["turns"])) for r in
            db.execute("SELECT * FROM ratings ORDER BY seq DESC")]


def _connect(root, write=False):
    path = root.resolve() / "ratings.sqlite3"
    if path.is_symlink():
        raise ValueError("评价库不能是符号链接")
    if write:
        path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path.as_uri() + ("?mode=rwc" if write else "?mode=ro"), uri=True)
    db.row_factory = sqlite3.Row
    return db


def _baseline(current, rows):
    if not current or not current["cohort"] or current["vote"] not in ACCEPTED:
        return None, 0
    samples, keys = [], {current["key"]}
    used = {current["thread"]: set(current["turns"])} if current["thread"] else {}
    for prior in rows:
        if (prior["seq"] >= current["seq"] or prior["key"] in keys
                or prior["cohort"] != current["cohort"] or prior["vote"] not in ACCEPTED
                or prior["accepted"] > current["saved"]):
            continue
        if (prior["task_time"] is not None and current["task_time"] is not None
                and prior["task_time"] >= current["task_time"]):
            continue
        if prior["thread"]:
            indices = used.setdefault(prior["thread"], set())
            if indices.intersection(prior["turns"]):
                continue
            indices.update(prior["turns"])
        keys.add(prior["key"])
        samples.append(prior["fresh"])
    return (median(samples) if len(samples) >= 3 else None), len(samples)


def build(root: Path, data: dict, *, compare=True) -> dict:
    """Read feedback without persisting any data from the dashboard or chat."""
    rows = []
    if (root / "ratings.sqlite3").exists():
        with closing(_connect(root)) as db:
            rows = _rows(db)
    reports = data.get("reports") or {}
    titles = {c["key"]: c["task"] for c in data["board"]}
    cards, preferences, history = {}, {}, []
    versions = {r["version"]: r for r in rows}
    for row in rows:
        kind = row["kind"]
        if kind not in preferences:
            preferences[kind] = _recommend(kind, [r for r in rows if r["kind"] == kind])
        history.append(dict(title=titles.get(row["key"], "已移出看板"),
                            **{k: row[k] for k in ("key", "kind", "mode", "vote", "fresh", "saved")}))
    for card in data["board"]:
        info = _identity(card, reports)
        kind = info["kind"]
        pref = preferences.setdefault(kind, _recommend(kind, []))
        row = versions.get(info["version"])
        baseline, n = _baseline(row, rows) if compare else (None, 0)
        cards[info["key"]] = dict(kind=kind, mode=pref["mode"], reason=pref["reason"],
                                  vote=row["vote"] if row else None, fresh=info["fresh"],
                                  baseline=baseline, n=n,
                                  diff=baseline - info["fresh"] if baseline is not None else None)
    for kind in DEFAULTS:
        preferences.setdefault(kind,_recommend(kind,[]))
    for kind in data.get("strategies",{}):
        preferences.setdefault(kind,dict(kind=kind,mode="balance",reason="自定义任务默认使用均衡模式。",n=0))
    return dict(cards=cards, history=history, preferences=list(preferences.values()))


def set_vote(root: Path, data: dict, key: str, vote: str):
    """Rate one current card. Re-evaluation of this sample replaces its prior vote."""
    if vote not in (*ACCEPTED, "miss", "fail", "clear"):
        raise ValueError("无效评价")
    cards = [c for c in data["board"] if c["key"] == key]
    if len(cards) != 1 or not isinstance(key, str) or not re.fullmatch(r"(?:topic|pin|task|project):[\w.-]{1,80}", key):
        raise ValueError("未找到唯一的看板卡片")
    info = _identity(cards[0], data.get("reports") or {})
    if vote == "clear" and not (root / "ratings.sqlite3").exists():
        return
    with closing(_connect(root, True)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute(SCHEMA)
        if vote == "clear":
            db.execute("DELETE FROM ratings WHERE version=?", (info["version"],))
            return
        saved = datetime.now(timezone.utc).isoformat(timespec="microseconds")
        prior = db.execute("SELECT * FROM ratings WHERE version=?", (info["version"],)).fetchone()
        accepted = saved if vote in ACCEPTED else None
        if prior:
            if accepted and prior["accepted"]:
                accepted = prior["accepted"]
            db.execute("UPDATE ratings SET vote=?,accepted=? WHERE seq=?", (vote, accepted, prior["seq"]))
            return
        db.execute("DELETE FROM ratings WHERE key=? AND sample=?", (key, info["sample"]))
        mode = (data.get("overrides") or {}).get(info["kind"])
        if mode not in MODES:
            mode = _recommend(info["kind"], [r for r in _rows(db) if r["kind"] == info["kind"]])["mode"]
        info.update(mode=mode, vote=vote, saved=saved, accepted=accepted, turns=json.dumps(info["turns"]))
        db.execute("""INSERT INTO ratings(key,sample,version,kind,mode,vote,fresh,cohort,thread,turns,task_time,saved,accepted)
                      VALUES(:key,:sample,:version,:kind,:mode,:vote,:fresh,:cohort,:thread,:turns,:task_time,:saved,:accepted)""",
                   info)
