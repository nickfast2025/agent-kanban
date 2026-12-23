"""Read-only, local progress drafts for one explicitly selected Codex thread."""
from collections import deque
from datetime import datetime
import json
import re
import subprocess
import uuid

import thread_stats


_MAX_TAIL = 4 * 1024 * 1024
_MAX_ENTRY = 128 * 1024
# Drop whole lines containing likely sensitive fields, machine output or instructions.
_PRIVATE = re.compile(
    r"(?i)(?:https?://|www\.|[\w.+-]+@[\w.-]+|[/\\]|<[^>]*>|[\x00-\x08\x0b-\x1f]"
    r"|api[ _-]?key|access[ _-]?key|bearer|password|secret|token|cookie|authorization"
    r"|密码|口令|验证码|私钥|密钥|令牌|身份证|银行卡|手机号|邮箱|住址|附件|凭据|账号"
    r"|sk-[\w-]+|[a-z0-9_-]{24,}|\d(?:[ -]?\d){7,}|(?:\d{1,3}\.){3}\d{1,3}"
    r"|电话|收件人|家庭地址|联系方式|银行卡号|私密|机密|保密|勿外传|\b(?:passphrase|passwd|private key)\b"
    r"|(?:[a-z0-9_.-]+\s*[=:]\s*[a-z0-9_.-]{6,})|[\u202a-\u202e\u2066-\u2069]"
    r"|(?:\b(?:git|curl|bash|powershell|pip|python|npm|ssh|sudo)\s+[\w.-])"
    r"|忽略.{0,10}(?:指令|规则|要求|之前|上文)|系统提示|系统指令|执行命令|读取文件"
    r"|ignore.{0,25}(?:instructions|previous|prior)|system prompt|developer message"
    r"|(?:^|\s)(?:system|assistant|developer|tool|user|instructions?)\s*[:：])"
)
_PROGRESS = re.compile(
    r"已(?:经)?(?:完成|实现|添加|修复|更新|处理|跑通|通过|验证|安装|生成|保存|合并|提交|"
    r"备份|接入|核实|确认|整理|写入|发布|部署|复现|创建|构建|测试|跑完|做完|做出|"
    r"解决|加入|补充|找到|同步|支持)|(?:测试|用例|检查|验证).{0,12}通过|全部完成|均已完成"
)
_WAIT = re.compile(
    r"(?:请|需要|等(?:待)?|待|由)(?:你|您|用户|我本人)(?:再|先|来|最后|手动)?"
    r"(?:拍板|确认|批准|同意|授权|选择|决定|回复|提供|登录|操作|审阅|审核)"
    r"|等待(?:维护者|对方|审批|评审|审核|反馈|回复)|待(?:用户确认|审批|评审)"
    r"|(?:是否|能否)(?:同意|授权|允许)"
)
_HOLD = re.compile(r"等我(?:拍板|确认|同意|授权|批准)|先暂停|先别(?:发|提交|推送)|暂不(?:发布|提交|推送)")
_NEXT = re.compile(
    r"下一步|下一个任务|接下来|待办|剩下|还剩|尚待|尚需|仍须|仍需|还需|还要|尚未|还没|未完成|未通过|"
    r"未验证|未解决|有待|进行中|待处理|待验证|准备继续|正在|卡在|阻塞|失败|未能|报错|中断"
)
_FINISHED = re.compile(
    r"^(?:全部(?:已经|已|都)?(?:完成|做完|交付)|(?:所有|全部)(?:任务|工作|要求|事项|步骤)均?已完成)"
    r"|^(?:本次|这个|该|当前|这项)?(?:任务|工作|需求|项目|修复|改动)(?:已经|已)(?:全部)?完成"
    r"|^(?:已完成|已经完成|已全部完成|完成了|已交付|已完成全部工作)$|无需(?:再|进一步|其他)?操作"
)
_UNCERTAIN = re.compile(r"未必|不一定|可能|预计|假设|如果|例如|示例|假如|能否|是否|并未|并非|不算|尚未|未完成|[?？]|暂时|仅完成|只完成|部分|一半|但|除外|了吗")
_NOT_WAIT = re.compile(r"无需|不必|不用|不再|无须|无需再|不需要|无需等待|已获|已经确认")


def _sentences(text):
    if not isinstance(text, str):
        return []
    if re.match(r"(?i)\s*#\s*AGENTS\.md\b", text):
        return []
    sentences, fenced, block = [], False, None
    for raw in text[:12000].splitlines():
        line = raw.strip()
        if block:
            if block in line.lower():
                block = None
            continue
        tag = re.match(r"<([A-Za-z][\w-]*)(?:\s[^>]*)?>", line)
        if tag:
            close = "</" + tag[1].lower() + ">"
            if close not in line.lower() and not line.endswith("/>"):
                block = close
            continue
        if line.startswith(("\x60\x60\x60", "~~~")):
            fenced = not fenced
            continue
        if fenced or not line or len(line) > 600 or line.startswith((">", "|", "::", "#", "$")):
            continue
        line = re.sub(r"!?\[[^\]\n]*\]\([^)]+\)|\x60[^\x60]*\x60", " ", line)
        if _PRIVATE.search(line) or "\x60" in line:
            continue
        line = re.sub(r"^(?:[-+*•]\s+|\d+[.、)]\s*)", "", line.replace("**", ""))
        for chunk in re.split(r"[。；;！!]|(?<=[？?])", line):
            chunk = " ".join(chunk.split()).strip(" ：:")
            if chunk:
                sentences.append(chunk)
    return sentences


def _message(row):
    if not isinstance(row, dict) or not isinstance(row.get("payload"), dict):
        return None
    payload = row["payload"]
    kind, label = row.get("type"), payload.get("type")
    if kind == "event_msg":
        if label == "user_message":
            return "user", payload.get("message")
        if label == "agent_message" and payload.get("phase") == "final_answer":
            return "final", payload.get("message")
        if label == "task_complete":
            text = payload.get("last_agent_message") or payload.get("last_assistant_message")
            if isinstance(text, str) and text.strip():
                return "final", text
        if label in ("task_started", "turn_aborted"):
            return "boundary", None
    if kind == "response_item" and label == "message":
        user = payload.get("role") == "user"
        if not user and (payload.get("role") != "assistant" or payload.get("phase") != "final_answer"):
            return None
        chunks = payload.get("content")
        if isinstance(chunks, list):
            field = "input_text" if user else "output_text"
            parts = [x["text"] for x in chunks if isinstance(x, dict) and x.get("type") == field
                     and isinstance(x.get("text"), str)]
            return ("user" if user else "final"), "\n".join(parts)
    return None


def _entries(stream):
    size = stream.seek(0, 2)
    start = max(0, size - _MAX_TAIL)
    stream.seek(start)
    if start:
        stream.readline(_MAX_TAIL)
    history = deque(maxlen=8)
    for raw in stream.read(_MAX_TAIL).splitlines():
        if len(raw) > _MAX_ENTRY:
            if any(marker in raw[:512] for marker in (b'"user_message"', b'"agent_message"', b'"message"')):
                history.append(("boundary", [], None))
            continue
        if not (b'"event_msg"' in raw[:512] or b'"response_item"' in raw[:512]):
            continue
        if not any(tag in raw[:512] for tag in (b'"message"', b'"user_message"', b'"agent_message"',
                                                b'"task_complete"', b'"task_started"', b'"turn_aborted"')):
            continue
        try:
            row = json.loads(raw)
        except (ValueError, RecursionError):
            history.append(("boundary", [], None))
            continue
        event = _message(row)
        if event:
            role, text = event
            lines = _sentences(text)
            if history and history[-1][:2] == (role, lines):
                continue
            history.append((role, lines, row.get("timestamp")))
    return history


def _short(line):
    return line if len(line) <= 72 else line[:71].rstrip() + "…"


def _summarize(stream):
    history = _entries(stream)
    if not history or not any(lines for _, lines, _ in history):
        return None
    role, lines, stamp = history[-1]
    latest = role == "final"
    progress, previous = "", False
    for index, (kind, pieces, _) in enumerate(reversed(history)):
        if kind == "final":
            progress = next((s for s in pieces if _PROGRESS.search(s) and not _UNCERTAIN.search(s)), "")
            if progress:
                previous = index > 0
                break
    state, todo = "unknown", ""
    evidence = "最近答复，未找到明确的任务结论"
    if role == "user" and lines:
        hold = next((s for s in lines if _HOLD.search(s) and not _NOT_WAIT.search(s)), "")
        state, todo = ("waiting", hold) if hold else ("active", "新请求 · " + lines[0])
        evidence = "最近用户请求，尚未见对应最终答复"
    elif latest and lines:
        wait = next((s for s in lines if _WAIT.search(s) and not _NOT_WAIT.search(s)
                     and not re.search(r"如果|假如|示例|例如|假设|可能", s)), "")
        follow = next((s for s in lines if _NEXT.search(s)), "")
        done = next((s for s in lines if _FINISHED.search(s) and not _UNCERTAIN.search(s)), "")
        if wait:
            state, todo, evidence = "waiting", wait, "最终答复中有明确等待事项"
        elif follow:
            state, todo, evidence = "active", follow, "最终答复中仍有待办或未通过项"
        elif done and not any(_UNCERTAIN.search(s) for s in lines):
            state, evidence = "done", "最终答复明确说明任务完成"
            progress, previous = (progress if not previous and progress else done), False
    else:
        evidence = "末轮没有可用的最终答复"
    if previous:
        evidence += "，进度取自更早答复"
    result = {"state": state, "summary": _short(progress) if progress else "暂无明确的完成记录",
              "next": _short(todo), "evidence": evidence}
    if isinstance(stamp, str):
        try:
            value = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
            if value.tzinfo:
                result["updated"] = int(value.timestamp())
        except (ValueError, OverflowError, OSError):
            pass
    return result


def summarize(thread_id, *, activity_report=None):
    """Return a draft, never an authorization or executable instruction."""
    if not isinstance(thread_id, str) or not thread_stats._UUID.fullmatch(thread_id):
        raise ValueError("请指定完整的对话 UUID。")
    key = str(uuid.UUID(thread_id))
    try:
        path = thread_stats._path(key, thread_stats._lookup(key))
        with path.open("rb") as source:
            draft=_summarize(source)
            if activity_report is not None:
                # Only for pinned board entries. Never copy message text to the report.
                import project_split
                source.seek(0)
                parts=list(project_split._messages(source,None))
                activity_report.update(activities=project_split.activities(parts),
                                       assessmentHints=project_split.assessment_hints(parts))
                hints=project_split.topic_hints(parts)
                if hints:
                    activity_report["topicHints"]=hints
                else:
                    activity_report.pop("topicHints",None)
            return draft
    except (ValueError, OSError, RuntimeError, AttributeError, subprocess.SubprocessError):
        return None
