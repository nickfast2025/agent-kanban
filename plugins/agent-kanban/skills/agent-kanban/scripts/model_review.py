"""Conservative, local per-turn suggestions. No provider calls or config changes."""
from contextlib import closing
from collections import Counter
from datetime import datetime, timezone, timedelta
from hashlib import sha256
import json
import sqlite3

import insights
import token_hub
from thread_stats import parse_ended_at

LEVELS=("low","medium","high","xhigh","ultra")
SHIFT_REASONS = ("quota", "difficulty", "other")
ROUTINE={
    "GPU 租赁咨询":"备选平台查询，保留配置、价格出处和库存核实步骤。",
    "GPU 选型与预算":"先估配置与时长，保留预算假设和硬件兼容性核对。",
    "PR 状态查询":"只查新增评论、检查和合并状态，发现异常再展开。",
    "推理原理学习":"先给出概念和一个例子，仍不清楚再展开。",
    "云主机操作指引":"只定位操作入口，实际开机、扣费前另行确认。",
    "实验结果解读":"根据已有结果解释结论和测试边界，不重跑实验。",
}
COMPLEX={"算子优化方案","算子性能实验","问题排查","代码开发","测试验证"}
OUTCOMES=("first","rework","unresolved")
CAUSES=("reasoning","context","environment","changed")


def review(turn,label,flags,outcome=None,cause=None):
    """Rule suggestions concern reasoning effort only, never model pricing."""
    effort=turn.get("effort")
    model=turn.get("model")
    def verdict(status,reason,level=None):
        return dict(status=status,reason=reason,target=level)
    def unknown(reason):
        return verdict("unknown",reason)
    if (turn.get("status")!="completed" or effort not in LEVELS or not model
            or model in ("unknown","mixed") or not insights._complete_turn(turn)):
        return unknown("缺少可核对的模型配置或完整用量，暂不推荐档位。")
    if any(name!=model for name in turn.get("usage_models",{})):
        return unknown("轮次配置和请求用量里的模型名不同，先核对来源，不归因于推理档位。")
    if cause=="environment" or ("blocked" in flags and not outcome):
        return unknown("存在工具、权限或环境阻碍。先排除阻碍，再判断档位。")
    if cause=="context":
        return unknown("先补齐缺少的输入、报错或验收要求，再按原配置复测。")
    if cause=="changed":
        return unknown("需求有变，先明确新的完成标准。不能据此推断原档位不足。")
    if outcome in ("rework","unresolved"):
        if cause!="reasoning":
            return unknown("返工或未解决可能有多种原因。补充原因后再判断是否要升档。")
        rank=LEVELS.index(effort)
        if rank==len(LEVELS)-1:
            return unknown("已在最高档仍有判断或实现偏差，建议拆分任务并独立核验。")
        return verdict("up","你反馈判断或实现有偏差。下次同样条件下试高一档，核对返工和验收结果。",LEVELS[rank+1])
    if "incomplete" in flags and not outcome:
        return unknown("答复提到了尚未解决的问题，需确认真实结果和原因。")
    if "risk" in flags:
        return unknown("涉及实际变更或费用，先保留人工核验，暂不给降档建议。")
    if label in ROUTINE and effort in ("high","xhigh","ultra") and "validation" in flags:
        return unknown("既有查询也有测试或实测线索，请先确认是否还有验证工作。")
    if label in ROUTINE and effort in ("high","xhigh","ultra"):
        return verdict("down",ROUTINE[label]+" 下次先试 medium，达不到要求再升档。","medium")
    if outcome=="first":
        return verdict("keep","你确认一次搞定。当前配置可作为下次的起点，尚不能证明它最省。",effort)
    if label in ROUTINE:
        return verdict("keep",ROUTINE[label]+" 当前已用较低档，先核对结果。",effort)
    if label in COMPLEX and effort in ("high","xhigh","ultra") and "validation" in flags:
        return verdict("keep","涉及实现或验证，答复中有测试或实验结果。先保留当前档位，仍需你验收。",effort)
    if label in COMPLEX and effort=="low":
        return unknown("任务可能涉及实现或验证。仅凭 low 无法判断能力不足，请确认是否返工。")
    return unknown("仅有配置和用量，无法判断档位是否合适。可补充完成情况。")


def _identity(thread,t):
    # Avoid storing chat identifiers or text in the feedback table.
    keys=("index","ended_at","model","effort","input_tokens","cached_input_tokens","output_tokens")
    raw=json.dumps([thread]+[t.get(k) for k in keys],separators=(",",":"))
    return sha256(raw.encode()).hexdigest()


def _feedback(root):
    if not (root/"tokens.sqlite3").is_file():
        return {}, {}
    with closing(token_hub.connect(root)) as db:
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        votes, shifts = {}, {}
        if "model_feedback" in tables:
            votes = {k:(vote,reason) for k,vote,reason in db.execute("SELECT sample,outcome,cause FROM model_feedback")
                     if vote in OUTCOMES and reason in (None,*CAUSES)}
        if "shift_reasons" in tables:
            shifts = {k:r for k,r in db.execute("SELECT sample,reason FROM shift_reasons") if r in SHIFT_REASONS}
        return votes, shifts


def _shift_target(thread, turn):
    return dict(thread=thread, index=turn["index"], model=turn.get("model") or "",
                effort=turn.get("effort") or "", ended_at=turn.get("ended_at") or "")


def record_shift(root, data, thread, fields):
    """A reason belongs to the destination turn, shared by any views containing it."""
    if not isinstance(fields, dict) or fields.get("reason") not in (*SHIFT_REASONS, "clear"):
        raise ValueError("请选择操作")
    index = fields.get("index")
    timeline = data["reports"].get(thread, {}).get("timeline", [])
    matches = [t for t in timeline if t.get("index") == index]
    if type(index) is not int or index < 1 or len(matches) != 1 or matches[0].get("status") != "completed":
        raise ValueError("这段脉络已经变化，请刷新后重试。")
    turn = matches[0]
    target = _shift_target(thread, turn)
    if (target["model"].strip().lower() in ("", "unknown", "auto", "default", "mixed", "none")
            or target["effort"] not in ("none", "minimal", *LEVELS)):
        raise ValueError("这段脉络已经变化，请刷新后重试。")
    for attr in ("model", "effort", "ended_at"):
        value = fields.get(attr)
        if ("" if value is None else value) != target[attr]:
            raise ValueError("这段脉络已经变化，请刷新后重试。")
    # A topic can begin a new stage on turn one of a different chat. Use the
    # server's report to identify the turn, never a supplied digest or free text.
    sample, reason = _identity(thread, turn), fields["reason"]
    with closing(token_hub.connect(root, True)) as db, db:
        if reason == "clear":
            db.execute("DELETE FROM shift_reasons WHERE sample=?", (sample,))
        else:
            db.execute("INSERT OR REPLACE INTO shift_reasons VALUES (?,?)", (sample, reason))
    reasons = [r for r in data["shiftReasons"] if (r["thread"], r["index"]) != (thread, index)]
    if reason != "clear":
        reasons.append(dict(target, reason=reason))
    data["shiftReasons"] = reasons


def populate(root,data):
    result={}
    data["checkup"]=result
    data["shiftReasons"] = []
    try:
        feedback, shifts = _feedback(root)
    except (OSError,sqlite3.Error,ValueError):
        data["warnings"].append("模型体检的完成反馈暂不可读。")
        feedback, shifts = {}, {}
    for thread,rep in data.get("reports",{}).items():
        activities=rep.get("activities",{})
        hints=rep.get("assessmentHints",{})
        rows={}
        reasons = {}
        for turn in rep.get("timeline",[]):
            index=turn.get("index")
            if type(index) is not int or index<=0 or turn.get("status")!="completed":
                continue
            if index in rows:
                rows[index]=None
                continue
            key=_identity(thread,turn)
            if key in shifts:
                reasons[index] = dict(_shift_target(thread, turn), reason=shifts[key])
            label=activities.get(str(index))
            flags=hints.get(str(index),[])
            vote,cause=feedback.get(key,(None,None))
            rows[index]=dict(index=index,sample=key,outcome=vote,cause=cause,
                             **review(turn,label,flags,vote,cause))
        result[thread]=[r for r in rows.values() if r]
        data["shiftReasons"].extend(reason for index, reason in reasons.items() if rows[index])
    data["effortWeek"]=weekly(root,data)


def weekly(root,data,scope=None,refs=None):
    """Configuration and usage labels are two observations, not server routing proof."""
    end=parse_ended_at(data.get("generated"))
    if not end:
        return []
    start=end.replace(hour=0,minute=0,second=0,microsecond=0)-timedelta(days=6)
    groups={}
    for thread,checks in data["checkup"].items():
        rep=data["reports"][thread]
        timeline={r["index"]:r for r in rep["timeline"]}
        for item in checks:
            i=item["index"]
            if refs is not None and (thread,i) not in refs:
                continue
            row=timeline[i]
            at=parse_ended_at(row.get("ended_at"))
            model,effort=row.get("model"),row.get("effort")
            if (not at or not start<=at<=end or effort not in LEVELS or not model
                    or model in ("auto","unknown","mixed","default")):
                continue
            key=sha256(json.dumps([model,effort]+([scope] if scope else [])).encode()).hexdigest()
            g=groups.setdefault(key,dict(key=key,model=model,effort=effort,turns=0,days=set(),
                unknown=0,requests=0,reported=Counter(),covered=0,signals=Counter(),vote=None,
                alternate=Counter()))
            g["turns"]+=1
            g["days"].add(at.astimezone(end.tzinfo).date())
            counts=row.get("usage_models",{})
            g["reported"].update(counts)
            g["requests"]+=row.get("requests",0)
            g["covered"]+=int(bool(counts) and sum(counts.values())==row.get("requests"))
            label=rep.get("activities",{}).get(str(i))
            if (label in ROUTINE and len(counts)==1 and model not in counts
                    and sum(counts.values())==row.get("requests") and not rep.get("assessmentHints",{}).get(str(i))
                    and item.get("outcome")=="first"):
                g["alternate"][(label,next(iter(counts)))]+=1
            if item["status"]=="unknown":
                g["unknown"]+=1
            else:
                g["signals"][(label,item["status"],item["target"])]+=1
    for g in groups.values():
        g["days"]=len(g["days"])
        g["enough"]=g["days"]>=2 and g["turns"]>=3
        g["different"]=sum(n for m,n in g["reported"].items() if m!=g["model"])
        signals=g["signals"]
        g["trials"]=[dict(label=label,model=other,n=n)
                     for (label,other),n in g.pop("alternate").most_common() if n>=3 and g["enough"]]
        g["findings"]=[]
        for (label,status,target),n in signals.most_common():
            if not g["enough"] or n<3 or not label:
                continue
            if any(k[0]==label and k[1]!=status for k in signals):
                continue
            other=next((h for h in groups.values() if h["model"]==g["model"] and h["effort"]==target),None)
            peer=other["signals"].get((label,"keep",target),0) if other and status!="keep" else 0
            g["findings"].append(dict(label=label,status=status,target=target,n=n,peer=peer))
    for g in groups.values():
        del g["signals"]
        g["findings"].sort(key=lambda f:f["status"]=="keep")
    return sorted(groups.values(),key=lambda g:(bool(g["different"]),
        any(f["status"]!="keep" for f in g["findings"]),g["turns"]),reverse=True)


def _topic_basis(data,topic):
    """Use only the completed turns attached to this topic. Never guess a mixed configuration."""
    configs=set()
    caution=False
    # A project's progress anchor takes precedence over optional background from other chats.
    primary=[p for p in topic["parts"] if not p.get("id")]
    for part in primary or topic["parts"]:
        report=data["reports"][part["thread"]]
        indexes=set(part["indexes"])
        turns=[t for t in report["timeline"] if t["index"] in indexes and t.get("status")=="completed"]
        if len(turns)!=len(indexes):
            return None
        for turn in turns:
            model,effort=turn.get("model"),turn.get("effort")
            if (not model or model in ("auto","mixed","unknown","default") or effort not in LEVELS
                    or any(name!=model for name in (turn.get("usage_models") or {}))):
                return None
            flags=report.get("assessmentHints",{}).get(str(turn["index"]),[])
            check=next((r for r in data.get("checkup",{}).get(part["thread"],[]) if r["index"]==turn["index"]),{})
            caution |= bool({"risk","blocked","incomplete"}.intersection(flags) or
                            check.get("outcome") in ("rework","unresolved"))
            configs.add((model,effort))
    if len(configs)!=1:
        return None
    model,effort=configs.pop()
    # Unscoped legacy feedback did not say which setting was rated.
    key=sha256(json.dumps(["topic-effort-v2",topic["key"],model,effort]).encode()).hexdigest()
    return dict(key=key,model=model,effort=effort,vote=None,caution=caution)


def _trial_id(topic_key):
    return sha256(("lite-trial-v1/" + topic_key).encode()).hexdigest()


def record_trial(root, data, key, fields):
    """A self-reported setting, separate from observed model/effort history."""
    topic = next((t for t in data["topics"] if t["key"] == key), None)
    if topic is None or not isinstance(fields, dict):
        raise ValueError("请选择主题。")
    effort, vote = fields.get("effort"), fields.get("vote")
    if effort not in LEVELS or vote not in ("high", "ok", "low", "clear"):
        raise ValueError("请选择试过的档位和效果。")
    with closing(token_hub.connect(root, True)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS lite_trials (topic TEXT PRIMARY KEY, effort TEXT, vote TEXT)")
        if vote == "clear":
            db.execute("DELETE FROM lite_trials WHERE topic=?", (_trial_id(key),))
        else:
            db.execute("INSERT OR REPLACE INTO lite_trials VALUES (?,?,?)", (_trial_id(key), effort, vote))
    topic["trial"] = None if vote == "clear" else dict(effort=effort, vote=vote)


def topic_feedback(root,data):
    end=parse_ended_at(data.get("generated"))
    if not end:
        return
    start=end.replace(hour=0,minute=0,second=0,microsecond=0)-timedelta(days=6)
    topics={}
    for t in data.get("topics",[]):
        t.pop("feedback",None)
        basis=_topic_basis(data,t)
        if basis:
            t["feedback"]=topics[basis["key"]]=basis
    # A whole window has a separate identity. Bind its feedback to the last
    # completed configuration and task label, never to a child project's card.
    data["chatFeedback"]={}
    for card in data.get("board",[]):
        if card.get("kind")!="pin":
            continue
        tid=card["thread"]
        report=data["reports"].get(tid,{})
        last=next((row for row in reversed(report.get("timeline",[])) if row.get("status")=="completed"),None)
        if not last:
            continue
        index=last["index"]
        label=report.get("activities",{}).get(str(index))
        scope=dict(key=[card["key"],label or index],parts=[dict(thread=tid,indexes=[index])])
        basis=_topic_basis(data,scope)
        if basis:
            basis["index"]=index
            data["chatFeedback"][card["key"]]=topics[basis["key"]]=basis
    if (not data.get("topics") and not topics) or not (root/"tokens.sqlite3").is_file():
        return
    with closing(token_hub.connect(root)) as db:
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lite_trials'").fetchone():
            trials = {k:dict(effort=e, vote=v) for k,e,v in db.execute("SELECT topic,effort,vote FROM lite_trials")
                      if e in LEVELS and v in ("high","ok","low")}
            for topic in data.get("topics", []):
                topic["trial"] = trials.get(_trial_id(topic["key"]))
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='effort_feedback'").fetchone():
            return
        for key,vote,saved in db.execute("SELECT config,vote,saved FROM effort_feedback"):
            at=parse_ended_at(saved)
            if key in topics and at and at>=start and vote in ("high","ok","low"):
                topics[key]["vote"]=vote


def record_effort(root,data,key,vote):
    g=next((t["feedback"] for t in data.get("topics",[]) if t.get("feedback",{}).get("key")==key),None)
    if not g:
        g=next((f for f in data.get("chatFeedback",{}).values() if f["key"]==key),None)
    if not g or vote not in ("high","ok","low","clear"):
        raise ValueError("请在具体卡片里反馈。")
    with closing(token_hub.connect(root,True)) as db,db:
        if vote=="clear":
            db.execute("DELETE FROM effort_feedback WHERE config=?",(key,))
        else:
            db.execute("INSERT OR REPLACE INTO effort_feedback VALUES (?,?,?)",
                       (key,vote,datetime.now(timezone.utc).isoformat()))
    g["vote"]=None if vote=="clear" else vote


def record(root,data,key,fields):
    sample=next((r for rows in data.get("checkup",{}).values() for r in rows if r["sample"]==key),None)
    if not sample or not isinstance(fields,dict):
        raise ValueError("请先刷新体检结果。")
    vote,cause=fields.get("outcome"),fields.get("cause")
    if (vote not in (*OUTCOMES,"clear") or cause not in (None,*CAUSES)
            or cause and vote not in ("rework","unresolved")):
        raise ValueError("请选择完成情况和对应原因。")
    with closing(token_hub.connect(root,True)) as db,db:
        if vote=="clear":
            db.execute("DELETE FROM model_feedback WHERE sample=?",(key,))
        else:
            db.execute("INSERT OR REPLACE INTO model_feedback VALUES (?,?,?,?)",
                       (key,vote,cause,datetime.now(timezone.utc).isoformat()))
    populate(root,data)
