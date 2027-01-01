"""Opt-in, read-only summary of one local Codex thread. Python 3.10+."""
from collections import Counter
from datetime import datetime
import json
import os
from pathlib import Path
import re
import recent
import subprocess
import sys
import threading
import uuid


COUNTS = ("input_tokens", "cached_input_tokens", "output_tokens", "total_tokens")
TURN_COUNTS = (*COUNTS, "reasoning_output_tokens")
MAX_LINE = 2 * 1024 * 1024
_QUOTED = re.compile(rb'"[^"\\]*(?:\\.[^"\\]*)*"')
_KEYS = {b'"' + k.encode() + b'"' for k in (
    "id", "session_id", "result", "thread", "path", "ephemeral", "type", "payload", "turn_id", "timestamp",
    "model", "effort", "info", "total_token_usage", "last_token_usage", "response_id",
    "thread_id","usage","turn_token_usage", *TURN_COUNTS)}
_VALUES = {b'"type"', b'"turn_id"', b'"model"', b'"effort"', b'"timestamp"'}
_UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.I)
_STAMP = re.compile(r"([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})"
                    r"(?:\.([0-9]{1,9}))?(Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])")


def parse_ended_at(value):
    """Accept only a valid timestamp with an explicit offset and no extra text."""
    match = _STAMP.fullmatch(value) if isinstance(value, str) else None
    if not match:
        return None
    stamp, fraction, offset = match.groups()
    # Python 3.10 accepts three or six fractional digits and a numeric UTC offset.
    fraction = ((fraction or "") + "000000")[:6]
    try:
        return datetime.fromisoformat(f"{stamp}.{fraction}" + ("+00:00" if offset == "Z" else offset))
    except ValueError:
        return None


def _metadata(raw, *, rpc=False, header=False, usage=False):
    """Discard non-metadata strings, including message text, before JSON decoding."""
    retain = {b'"id"', b'"path"'} if rpc else _VALUES
    if header:
        retain = {b'"id"', b'"session_id"', b'"type"'}
    if usage:
        retain = {b'"type"',b'"thread_id"',b'"turn_id"',b'"response_id"',b'"timestamp"',b'"model"'}
    key = None

    def filter_string(match):
        nonlocal key
        end = match.end()
        while end < len(raw) and raw[end] in b" \t\r\n":
            end += 1
        if raw[end:end + 1] == b":":
            key = match.group() if match.group() in _KEYS else None
            return key or b'"_"'
        keep = key in retain
        key = None
        return match.group() if keep else b'""'

    return json.loads(_QUOTED.sub(filter_string, raw))


def _lookup(thread_id):
    executable = recent.codex_executable()
    if not executable:
        raise ValueError("未找到本机 Codex 命令行。")
    proc = subprocess.Popen(
        [executable, "app-server", "--stdio"], stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    timer = threading.Timer(20, proc.kill)
    timer.start()

    def call(method, params, number=None):
        request = {"method": method, "params": params}
        if number is not None:
            request["id"] = number
        proc.stdin.write(json.dumps(request).encode() + b"\n")
        proc.stdin.flush()
        if number is None:
            return
        for line in proc.stdout:
            response = _metadata(line, rpc=True)
            if response.get("id") == number:
                return response.get("result") or {}
        raise ValueError("Codex 未返回线程信息或查询超时。")

    try:
        call("initialize", {"clientInfo": {"name": "handoff_stats", "version": "0.15.0"}}, 1)
        call("initialized", {})
        data = call("thread/read", {"threadId": thread_id, "includeTurns": False}, 2)
        thread = data.get("thread") or {}
        if thread.get("id") != thread_id or thread.get("ephemeral"):
            raise ValueError("线程不存在、未保存或不可访问。")
        return thread.get("path")
    finally:
        timer.cancel()
        try:
            proc.stdin.close()
            proc.wait(timeout=2)
        except (OSError, subprocess.TimeoutExpired):
            proc.kill()
            proc.wait()
        proc.stdout.close()


def _path(thread_id, name):
    if not isinstance(name, str) or not name:
        raise ValueError("Codex 未返回本地线程文件，无法统计。")
    home = Path(os.getenv("CODEX_HOME") or Path.home() / ".codex").expanduser()
    if os.name == "nt":
        # Codex may return an extended Windows drive path from canonicalization.
        def local(p):
            text = str(p)
            if re.match(r"^\\\\\?\\[A-Za-z]:\\", text):
                text = text[4:]
            if text.startswith(("\\\\", "//")):
                raise ValueError("仅支持本机工作目录。")
            return Path(text)
        home, name = local(home), local(name)
    home = home.resolve()
    base = home / "sessions"
    candidate = Path(name)
    # Some Codex rollouts append a second UUID. Only the first identifies
    # the selected thread. Never search the directory for a partial match.
    expected = re.compile(r"rollout-(?:[0-9Tt:.Zz+-]+-)?" + re.escape(thread_id)
                          + r"(?:_" + _UUID.pattern + r")?\.jsonl", re.I)
    if (not candidate.is_absolute() or not candidate.is_relative_to(base)
            or ".." in candidate.parts or not expected.fullmatch(candidate.name)
            or base.resolve() != base or candidate.resolve() != candidate or not candidate.is_file()):
        raise ValueError("指定线程没有匹配的本机 sessions 文件，未读取其他线程。")
    if "_" in candidate.name:
        with candidate.open("rb") as stream:
            raw = stream.readline(MAX_LINE + 1)
        if len(raw)>MAX_LINE:
            raise ValueError("无法核实本机对话文件头。")
        try:
            header = _metadata(raw, header=True)
        except (ValueError, RecursionError):
            raise ValueError("无法核实本机对话文件头。") from None
        meta = header.get("payload") if isinstance(header, dict) else None
        if (not isinstance(meta, dict) or header.get("type") != "session_meta"
                or meta.get("id") != thread_id or meta.get("session_id", thread_id) != thread_id):
            raise ValueError("本机对话文件头与所选对话不匹配。")
    return candidate


def _records(stream, warn):
    while True:
        raw = stream.readline(MAX_LINE + 1)
        if not raw:
            return
        if len(raw) > MAX_LINE:
            explicit = b'"token_usage_record"' in raw[:512]
            relevant = any(k in raw[:512] for k in (b'"turn_context"', b'"event_msg"', b'"token_usage_record"'))
            while raw and not raw.endswith(b"\n"):
                raw = stream.readline(MAX_LINE + 1)
            if relevant:
                warn("有超长元数据行被跳过，统计可能不完整。")
                yield "gap", {"usage_record":explicit}
            continue
        explicit = b'"token_usage_record"' in raw[:512]
        if not (explicit or b'"turn_context"' in raw[:512] or b'"event_msg"' in raw[:512]):
            if raw.strip() and not raw.rstrip().endswith(b"}"):
                warn("已跳过不完整的记录。")
                yield "gap", {}
            continue
        try:
            row = _metadata(raw,usage=explicit)
            kind = row.get("type")
            data = row.get("payload")
            if not isinstance(data, dict):
                raise ValueError()
            if kind == "token_usage_record":
                data["timestamp"]=row.get("timestamp")
                yield kind,data
            elif kind == "turn_context":
                yield kind, data
            elif kind == "event_msg" and data.get("type") in ("task_started", "task_complete", "turn_aborted", "token_count"):
                if data["type"] == "task_complete":
                    stamp = row.get("timestamp")
                    data["ended_at"] = stamp if parse_ended_at(stamp) is not None else None
                yield data["type"], data
        except (ValueError, AttributeError, RecursionError):
            warn("已跳过格式异常的记录。")
            yield "gap", {"usage_record":explicit}


def _count(value):
    return value if type(value) is int and 0 <= value <= 2**63 - 1 else None


class _TurnDeltas:
    """Assign an increment only inside one unambiguous turn interval."""
    def __init__(self, warn):
        self.warn = warn
        self.active = set()
        self.started = set()
        self.closed = set()
        self.observed = set()
        self.blocked = set()
        self.deltas = {}
        self.previous = None
        self.first = True

    def gap(self):
        self.previous = None
        self.first = False
        self.blocked.update(self.active)

    def begin(self, tid, explicit):
        if tid in self.closed or (explicit and tid in self.active):
            self.blocked.add(tid)
            self.warn("轮次边界重复或顺序不明，相关差量留空。")
        self.active.add(tid)
        if explicit:
            self.started.add(tid)
        if len(self.active) > 1:
            self.blocked.update(self.active)
            self.warn("存在重叠轮次，相关差量留空。")

    def end(self, tid):
        if tid in self.closed and tid not in self.active:
            return
        if tid not in self.active:
            self.gap()
            self.warn("部分结束记录缺少对应的开始边界。")
        self.active.discard(tid)
        self.closed.add(tid)
        self.first = False
        if tid not in self.observed:
            # A missing final counter cannot serve as a baseline for the next turn.
            self.previous = None

    def usage(self, tid, current, last_request):
        before = self.previous
        first = self.first
        self.first = False
        self.previous = current
        if not self.active and tid is None:
            return  # A counter outside all turns can only anchor later increments.
        if len(self.active) != 1 or (tid is not None and (not isinstance(tid, str) or tid not in self.active)):
            self.warn("部分用量无法对应唯一轮次，相关差量留空。")
            self.blocked.update(self.active)
            if isinstance(tid, str) and tid in self.closed:
                self.blocked.add(tid)
            return
        owner = next(iter(self.active))
        self.observed.add(owner)
        if before is None:
            # Do not charge the preceding history to the first visible request.
            matched = (first and owner in self.started and isinstance(last_request, dict)
                       and current["total_tokens"] is not None
                       and all(_count(last_request.get(k)) == current[k] for k in TURN_COUNTS))
            if not matched:
                self.warn("部分轮次缺少可验证的起始累计值，差量留空。")
                self.blocked.add(owner)
                return
            before = dict.fromkeys(TURN_COUNTS, 0)
        delta = {k: current[k] - before[k] if current[k] is not None and before[k] is not None else None
                 for k in TURN_COUNTS}
        if any(v is not None and v < 0 for v in delta.values()):
            self.warn("累计用量出现倒退，相关轮次差量留空。")
            self.blocked.add(owner)
            self.previous = None
            return
        if current == before:
            return  # Duplicate counters are not evidence of a zero-cost turn.
        totals = self.deltas.setdefault(owner, dict.fromkeys(TURN_COUNTS, 0))
        for key, amount in delta.items():
            totals[key] = totals[key] + amount if totals[key] is not None and amount is not None else None

    def row(self, index, tid, model, effort, outcome):
        status = {"task_complete": "completed", "turn_aborted": "aborted"}.get(outcome, "open")
        values = dict.fromkeys(TURN_COUNTS)
        if status == "completed":
            if tid not in self.blocked and tid in self.deltas:
                values = self.deltas[tid]
        return {"index": index, "model": model, "effort": effort, "status": status, **values}


class TurnReadings:
    """Accept only a complete sequence of matching request and per-turn counts."""
    def __init__(self, thread):
        self.thread=thread
        self.seen={}
        self.totals={}
        self.n=Counter()
        self.invalid=set()
        self.stamps={}
        self.models={}
        self.conflicts=set()

    def add(self,tid,data):
        uid=data.get("response_id")
        if (not isinstance(uid,str) or not 1<=len(uid)<=256
                or (self.thread and data.get("thread_id")!=self.thread)):
            self.invalid.add(tid)
            return
        values=[]
        for key in ("usage","turn_token_usage"):
            u=data.get(key)
            if not isinstance(u,dict) or any(_count(u.get(k)) is None for k in TURN_COUNTS):
                self.invalid.add(tid)
                return
            if (u["input_tokens"]<u["cached_input_tokens"] or u["output_tokens"]<u["reasoning_output_tokens"]
                    or u["input_tokens"]+u["output_tokens"]!=u["total_tokens"]):
                self.invalid.add(tid)
                return
            values.append(tuple(u[k] for k in TURN_COUNTS))
        model=data.get("model")
        if (not isinstance(model,str) or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,100}",model)
                or model.lower().startswith(("sk-","ghp_","github_pat_","akia","aiza"))
                or model.lower() in ("auto","unknown","mixed","default") or _UUID.search(model)):
            model=None
        if uid in self.seen:
            old=self.seen[uid]
            if old[:2]!=(tid,values):
                self.invalid.update((tid,old[0]))
            if old[2]!=model:
                self.conflicts.add(tid)
            return
        self.seen[uid]=(tid,values,model)
        before=self.totals.get(tid,(0,)*len(TURN_COUNTS))
        if tuple(a+b for a,b in zip(before,values[0]))!=values[1]:
            self.invalid.add(tid)
            return
        self.totals[tid]=values[1]
        self.n[tid]+=1
        if model:
            self.models.setdefault(tid,Counter())[model]+=1
        if parse_ended_at(data.get("timestamp")):
            self.stamps[tid]=data["timestamp"]

    def attach(self,tid,row,warn):
        if tid in self.invalid:
            row.update(dict.fromkeys(TURN_COUNTS))
            warn("部分轮次的请求与累计读数不一致，未用于对照。")
        elif tid in self.totals and row["status"] in ("completed","open"):
            raw=dict(zip(TURN_COUNTS,self.totals[tid]))
            row["requests"]=self.n[tid]
            if tid in self.models and tid not in self.conflicts:
                row["usage_models"]=dict(self.models[tid])
            row["last_reading"]=self.stamps.get(tid)
            if row["status"]=="completed":
                if row["total_tokens"] is not None and any(row[k]!=v for k,v in raw.items() if row[k] is not None):
                    row["reconciled"]=True
                row.update(raw,reading_source="turn")
            else:
                row["provisional"]=raw["input_tokens"]-raw["cached_input_tokens"]+raw["output_tokens"]


def _summarize(stream, thread=None):
    warnings = {}
    def warn(message):
        warnings.setdefault(message, None)

    contexts, outcomes, completion_times = {}, {}, {}
    unkeyed = Counter()
    latest = dict.fromkeys(COUNTS)
    seen = False
    tracker = _TurnDeltas(warn)
    direct = TurnReadings(thread)
    for kind, data in _records(stream, warn):
        if kind=="token_usage_record":
            tid=data.get("turn_id")
            if isinstance(tid,str) and tid.strip() and len(tid)<=128:
                direct.add(tid,data)
            else:
                direct.invalid.update(tracker.active)
            continue
        if kind == "gap":
            if data.get("usage_record"):
                direct.invalid.update(tracker.active)
            tracker.gap()
            continue
        if kind == "token_count":
            info = data.get("info")
            total = info.get("total_token_usage") if isinstance(info, dict) else None
            if not isinstance(total, dict) or not total:
                warn("部分用量事件缺少累计值，采用最后可用的累计记录。")
                tracker.gap()
                continue
            current = {k: _count(total.get(k)) for k in TURN_COUNTS}
            for key in COUNTS:
                value = current[key]
                if value is None:
                    warn("部分累计用量缺失或异常，未知值未按零计算。")
                if value is not None and latest[key] is not None and value < latest[key]:
                    warn("累计用量出现倒退，仅展示最后一条累计记录。")
            tracker.usage(data.get("turn_id"), current, info.get("last_token_usage"))
            latest, seen = {k: current[k] for k in COUNTS}, True
            continue
        tid = data.get("turn_id")
        if not isinstance(tid, str) or not tid.strip() or len(tid) > 128:
            tracker.gap()
            if kind in ("turn_context", "task_started"):
                warn("已忽略缺少轮次标识的配置或开始事件。")
            else:
                unkeyed[kind] += 1
                warn("部分结束事件缺少轮次标识，按事件计数，可能重复。")
            continue
        if kind == "task_started":
            tracker.begin(tid, explicit=True)
            continue
        if kind != "turn_context":
            if kind == "task_complete" and data.get("ended_at"):
                stamp = data["ended_at"]
                if tid in completion_times and completion_times[tid] != stamp:
                    completion_times[tid] = None
                    warn("同一轮存在多个结束时间，未归入日历统计。")
                else:
                    completion_times[tid] = stamp
            if tid in outcomes and outcomes[tid] != kind:
                warn("部分轮次结束状态冲突，采用最后记录。")
                tracker.blocked.add(tid)
                direct.invalid.add(tid)
            tracker.end(tid)
            outcomes[tid] = kind
            continue
        tracker.begin(tid, explicit=False)
        sets = contexts.setdefault(tid, (set(), set()))
        for key, values in zip(("model", "effort"), sets):
            label = data.get(key)
            if label is None:
                continue
            if isinstance(label, str) and re.fullmatch(r"[a-zA-Z0-9_.-]{1,100}", label) and not _UUID.search(label):
                values.add(label)
            else:
                warn("部分配置不能识别，已忽略。")

    def reduce_label(values):
        return "mixed" if len(values) > 1 else next(iter(values), None)

    timeline = []
    for i, (tid, (models, efforts)) in enumerate(contexts.items(), 1):
        row = tracker.row(i, tid, reduce_label(models), reduce_label(efforts), outcomes.get(tid))
        direct.attach(tid,row,warn)
        if row["status"]=="completed" and row["total_tokens"] is None:
            warn("部分已完成轮次无法确定完整用量，未按零计算。")
        if row["status"] == "completed" and completion_times.get(tid):
            row["ended_at"] = completion_times[tid]
        timeline.append(row)
    groups = Counter((t["model"], t["effort"]) for t in timeline)
    ends = Counter(outcomes.values()) + unkeyed
    if not contexts:
        warn("没有可统计的轮次配置。")
    if outcomes.keys() - contexts.keys():
        warn("有结束事件未找到对应的轮次配置。")
    if not seen:
        warn("没有可用的累计用量。")
    return {
        "turns": len(contexts), "completed": ends["task_complete"], "aborted": ends["turn_aborted"],
        "mixed": sum(len(models) > 1 for models, _ in contexts.values()),
        "models": [{"model": model, "effort": effort, "turns": count}
                   for (model, effort), count in groups.most_common()],
        "timeline": timeline, "usage": latest, "warnings": list(warnings)
    }


def summarize(thread_id):
    """Read only the requested thread; never include paths or identifiers in the result."""
    if not isinstance(thread_id, str) or not _UUID.fullmatch(thread_id):
        raise ValueError("请指定一个完整的 Codex 线程 UUID。")
    thread_id = str(uuid.UUID(thread_id))
    try:
        name = _lookup(thread_id)
        path = _path(thread_id, name)
        with path.open("rb") as stream:
            return _summarize(stream,thread_id)
    except (OSError, subprocess.SubprocessError, RuntimeError, AttributeError, json.JSONDecodeError):
        raise ValueError("读取本地线程元数据失败。") from None


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    try:
        if len(sys.argv) != 2:
            raise ValueError("用法：python thread_stats.py THREAD_ID")
        print(json.dumps(summarize(sys.argv[1]), ensure_ascii=False, indent=2))
    except ValueError as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
