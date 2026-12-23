"""Local task hints. The board runs these patterns in memory in the browser."""
import json
import os
import re
import sys
import unicodedata


WEEKLY = "周报整理"
SKIP = (r"不要|不用|无需|不需要|不想|(?:别|不)(?:写|做|弄|整理|出|管|生成|发|汇总)|先别|暂不|取消|暂停|"
        r"怎么用|怎么写|怎么设置|是什么|什么意思|能否识别|能识别|识别到|匹配到|"
        r"如何|举例|例如|比如|假如|如果|当我输入|任务偏好|任务类型|周报功能|周报模板|周报提醒|"
        r"已确认任务|确认采用|^忽略|^调整")
WEEK_PATTERN = (r"周报(?!错|价|警|名|销|税|表单)|每周小结|每周总结|一周回顾|"
                r"(?:本周|这周|这一周|这星期|这个星期|这礼拜|上周)(?:的)?(?:工作)?(?:总结|小结|汇总|回顾)|"
                r"(?:总结|汇总|回顾|梳理|整理)(?:一下|下)?(?:本周|这周|这一周|这星期|这个星期|这礼拜|上周)"
                r"(?:$|的?工作|的?进展|干的活|做的事)|"
                r"(?:本周|这周|这星期|这个星期|上周)(?:的)?(?:工作|进展|干的活|做的事|完成的事)(?:都)?(?:汇总|整理|总结|梳理)")
BUILTINS = {
    "PR刷新": r"(?:刷新|看看|查下|查一下|核对|跟进|更新).{0,14}pr(?![a-z])|pr(?:[0-9]+)?(?:刷新|进度|状态|更新|有回复|新评论)",
    "备份": "备份|打个备份",
    "资料整理": "整理资料|资料整理|整理一下资料|汇总资料",
    "调试": "调试|排查报错|修复报错|排查故障|修一下bug",
    "开发": "开发功能|开发一个|实现功能|新增功能|加个功能",
    "评测": "评测|跑分|性能测试",
    "方案分析": "分析方案|方案分析|对比方案|比较方案",
}


def normalize(value):
    return re.sub(r"[\s，。！？、,!?：:；;“”‘’「」#]", "", unicodedata.normalize("NFKC", value).lower())


def rules(strategies):
    entries = [dict(kind=k, pattern=v) for k, v in BUILTINS.items()]
    for kind in strategies:
        if kind in BUILTINS or kind == "其他":
            continue
        full = normalize(kind)
        stem = re.sub(r"(整理|汇总|管理|跟进|复盘|优化|撰写|编写)$", "", full)
        terms = [full]
        if len(stem) >= 2 and stem not in ("工作", "内容", "项目", "任务", "文件", "代码", "资料", "数据"):
            terms.append(stem)
        entry = dict(kind=kind, terms=list(dict.fromkeys(terms)))
        if kind == WEEKLY:
            entry = dict(kind=kind, pattern=WEEK_PATTERN)
        entries.append(entry)
    return dict(skip=SKIP, entries=entries)


def chat_hint(prompt, strategies, mode):
    """Optional chat support is deliberately limited to unambiguous weekly requests."""
    if WEEKLY not in strategies or not isinstance(prompt, str) or len(prompt) > 120 or "\n" in prompt:
        return {}
    text = normalize(prompt)
    if re.search(SKIP, text) or not re.search(WEEK_PATTERN, text):
        return {}
    for item in rules(strategies)["entries"]:
        if item["kind"] == WEEKLY:
            continue
        if any(t in text for t in item.get("terms", [])) or ("pattern" in item and re.search(item["pattern"], text)):
            return {}
    context = ("若用户要求周报整理，只澄清影响内容的缺失信息，最多问一句，等用户回复后再执行。"
               "例如「本周周报按已完成的事、遇到的问题、下周计划三项来写，可以吗？」"
               "尊重用户指定的时间与范围，要求已明确时直接起草，不要询问工具设置，不对外发送。")
    return {"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": context}}


def hook():
    result = {}
    # Disabled installations must not parse any chat text or open the database.
    if os.getenv("AGENT_KANBAN_CHAT_HINTS") == "1":
        try:
            raw = sys.stdin.buffer.read(65537)
            event = json.loads(raw.decode("utf-8")) if len(raw) <= 65536 else {}
            if isinstance(event, dict) and event.get("hook_event_name") == "UserPromptSubmit":
                import handoff
                import token_hub
                root = handoff.database().parent
                prefs = token_hub.strategies(root)
                result = chat_hint(event.get("prompt"), prefs, None)
        except Exception:
            # A missing or busy local store should never interrupt chat or echo its content.
            pass
    print(json.dumps(result))
