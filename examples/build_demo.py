"""Build a portable offline board from the fixed fictional cases only.

No workspace, account, session logs, installed tools or settings are queried.
"""
from collections import Counter
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
sys.path.insert(0, str(BASE / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import dashboard
import periods
from model_review import review

NOW = datetime(2025, 4, 18, 9, 0, tzinfo=timezone.utc)
OUTCOMES = (None, "first", "rework", "unresolved")
CAUSES = (None, "reasoning", "context", "environment", "changed")


def sample(travel=False):
    fixture = "travel" if travel else "cases"
    examples = json.loads((HERE / (fixture + ".json")).read_text(encoding="utf-8"))
    data = dict(demo=True, live=True, workspace=True, view="home", generated=NOW.isoformat(),
                items=[], history=[], warnings=[], autosave=[], usage=[], reports={}, stories={},
                tools={"codex": True}, checkup={}, recent=[], topics=[], pins=[], board=[],
                chatFeedback={}, linked=[], strategies={"周报整理": {}}, revision="example",
                intentRules={"skip": "^(?:不要|取消)", "entries": [
                    {"kind": "周报整理", "terms": ["周报", "本周小结"]},
                    {"kind": "PR刷新", "terms": ["pr", "合并请求"]},
                    {"kind": "调试", "terms": ["排查", "出错", "报错"]}]})
    data["sampleEnglish"] = json.loads((HERE / (fixture + ".en.json")).read_text(encoding="utf-8"))
    groups = {}
    for n, row in enumerate(examples, 1):
        tid = f"sample-trip-{n}" if travel else f"sample-{n}"
        key = "pin:" + tid
        model = "Breeze" if n in (5, 6) else "Nova"
        timeline, checks, turns, counts = [], [], {}, Counter()
        for i, case in enumerate(row["turns"], 1):
            ago, topic, label, stage, summary, question, answer, effort, fresh, cache, out, *vote = case
            stamp = (NOW - timedelta(minutes=ago)).isoformat()
            t = dict(index=i, model=model, effort=effort, ended_at=stamp, status="completed",
                     input_tokens=fresh + cache, cached_input_tokens=cache, output_tokens=out,
                     requests=1 + fresh // 1100, total_tokens=fresh + cache + out)
            timeline.append(t)
            counts[effort] += 1
            flags = ["validation"] if label == "测试验证" else []
            outcome = vote[0] if vote else None
            cause = "reasoning" if outcome == "rework" else None
            decisions = {str(v) + "/" + str(c): review(t, label, flags, v, c)
                         for v in OUTCOMES for c in (CAUSES if v in ("rework", "unresolved") else [None])}
            checks.append(dict(index=i, sample=f"case-{n}-{i}", outcome=outcome, cause=cause,
                               choices=decisions, **decisions[f"{outcome}/{cause}"]))
            turns[i] = dict(phase=stage, text=summary, user=question, final=answer, topic=topic,
                            label=label, stamp=stamp)
            groups.setdefault(topic, []).append(dict(thread=tid, indexes=[i]))
        usage = {k: sum(t[k] for t in timeline)
                 for k in ["input_tokens", "cached_input_tokens", "output_tokens", "total_tokens"]}
        data["reports"][tid] = dict(title=row["title"], timeline=timeline, turns=len(timeline),
                                   completed=len(timeline), usage=usage, examples=turns,
                                   models=[dict(model=model, effort=k, turns=v) for k,v in counts.items()],
                                   activities={i:v["label"] for i,v in turns.items()})
        data["checkup"][tid] = checks
        card = dict(kind="pin", thread=tid, key=key, task=row["title"], source="模拟记录",
                    done=row["done"], next=row["next"], state=row["state"], saved=stamp)
        data["recent"].append(dict(id=tid, title=row["title"], folder=row["folder"], model=model,
                                   effort=effort, updated=stamp, exampleCard=card))
        if n in (1, 2):
            data["board"].append(card)
            data["pins"].append(tid)
        if n in (1, 3, 4, 6):
            data["history"].append(dict(task=row["title"], id=f"EX-{n:02}", done=row["done"],
                                        revision=1, thread=tid, saved=stamp))
    data["recent"].sort(key=lambda x: x["updated"], reverse=True)
    data["history"].sort(key=lambda x: x["saved"], reverse=True)
    if travel:
        # The fourth trip turn is discoverable but not yet linked.
        linked = [part for part in groups["成都旅行"] if part["indexes"] == [1]]
        data["topics"] = [dict(key="custom:trip", name="成都旅行", parts=linked, state="active")]
        for j, part in enumerate(data["topics"][0]["parts"]):
            part["id"] = f"trip-{j}"
        data["periods"] = periods.summarize(data["reports"], now=NOW)
        data["shiftReasons"] = []
        return data
    data["travel"] = sample(travel=True)
    for i, name in enumerate(["菜单搜索", "相册首屏性能", "优惠券叠加", "周报整理"], 1):
        parts = groups[name]
        for j, part in enumerate(parts):
            part["id"] = f"piece-{i}-{j}"
        data["topics"].append(dict(key=f"custom:sample-{i}", name=name, parts=parts,
                                   state=("done","waiting","active","done")[i-1]))
    data["shiftReasons"] = []
    for source, index, reason in [("sample-4", 3, "difficulty"), ("sample-5", 1, "quota")]:
        turn = data["reports"][source]["timeline"][index - 1]
        data["shiftReasons"].append(dict(thread=source, index=index, reason=reason,
                                         model=turn["model"], effort=turn["effort"], ended_at=turn["ended_at"]))
    data["periods"] = periods.summarize(data["reports"], now=NOW)
    return data


def render_demo():
    text = dashboard.render(sample())
    notice = ('<div class="sample-bar"><b>模拟数据</b>'
              '<span>所有对话、模型与用量均为虚构。修改仅在当前页面有效。</span></div>')
    text = text.replace("<!--DEMO_NOTICE-->", notice)
    text = text.replace("<head>", """<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'">""")
    text = text.replace("<title>AI 任务看板", "<title>离线演示")
    text = text.replace("</head>", """<style>
    #ah-workbench-02 .sample-bar{padding:10px clamp(14px,3.1vw,32px);background:var(--soft,rgba(59,181,155,.1));display:flex;gap:5px 14px;align-items:center;flex-wrap:wrap;font-size:13px;line-height:1.6}
    #ah-workbench-02 .sample-bar b{white-space:nowrap;color:light-dark(#065f52,#89e5d1)}
    </style></head>""")
    text = text.replace("Start-Local.cmd", "demo.html")
    text = text.replace("本机交互版", "离线演示版").replace("本机用量监控", "模拟用量监控")
    text = text.replace("在本机读取这条对话", "读取这条模拟对话").replace("在本机提取进度与用量，刷新时更新。", "从示例提取进度与用量。")
    text = text.replace("仅按需读取这一段。可能含敏感信息的行、代码和过长内容已略去。回原对话可查看完整聊天。", "仅展示虚构样例。点「示例对话」可以查看整个窗口。")
    text = text.replace("使用本机最近列表的累计读数，日志缺失时采用索引总量。", "示例总量按每个窗口汇总，含缓存。")
    text = text.replace("本页可见时每分钟更新", "固定的模拟时段")
    text = text.replace("每条对话只计一次", "每条示例对话只计一次")
    text = text.replace("仅更新卡片，不改原始断点和聊天。", "修改仅在本页生效。")
    text = text.replace("Codex 最近对话", "Codex 示例对话")
    if any(name in text for name in ("fetch(", "file:///", "codex://", "window.openai",
                                     'type="file"', ".arrayBuffer()", "https://github.com/")):
        raise ValueError("Offline assets must be self-contained")
    text = "\n".join(line.rstrip() for line in text.split("\n"))
    return text


def render_site():
    """Publish only the fictional board, without serving project or user files."""
    page = render_demo()
    page = page.replace("离线演示", "在线演示").replace("离线示例", "在线示例")
    page = page.replace("Offline demo", "Online demo").replace("offline demo", "online demo")
    page = page.replace("在线演示版 · 可保存修改", "在线演示 · 刷新后重置")
    page = page.replace("Local board · Changes can be saved", "Online demo · Reload to reset")
    meta = (
        '<meta name="referrer" content="no-referrer">'
        '<meta name="description" content="Try Agent Kanban with fictional Codex chats. '
        'Choose reasoning effort and follow a topic across chats. '
        '用 Codex 时，哪件事值得让 AI 多想一会儿？上次聊到哪儿了？看换挡建议，把散在不同窗口里的对话放到一起。">'
        '<meta property="og:type" content="website">'
        '<meta property="og:title" content="Agent Kanban for Codex | Reasoning effort and chat timelines">'
        '<meta property="og:description" content="Trace model and effort changes across chats. '
        'See token use at each stage and get a suggestion for the next task. You decide whether to switch.">'
        '<meta property="og:url" content="https://nickfast2025.github.io/agent-kanban/">'
        '<meta property="og:image" content="https://nickfast2025.github.io/agent-kanban/en/preview.png">'
        '<meta name="twitter:card" content="summary_large_image">'
        '<link rel="canonical" href="https://nickfast2025.github.io/agent-kanban/">'
        '<style>#ah-workbench-02 .sample-bar a{color:inherit;margin-inline-start:auto;'
        'white-space:nowrap;text-underline-offset:3px}</style>'
    )
    link = ('<a href="https://github.com/nickfast2025/agent-kanban" '
            'target="_blank" rel="noopener noreferrer">GitHub ↗</a>')
    page = page.replace("</head>", meta + "</head>", 1)
    return page.replace("修改仅在当前页面有效。</span>", "修改仅在当前页面有效。</span>" + link, 1)


def build_site():
    target = BASE / "dist" / "pages"
    target.mkdir(parents=True, exist_ok=True)
    (target / "index.html").write_text(render_site(), encoding="utf-8", newline="\n")
    (target / ".nojekyll").write_bytes(b"")


def build():
    (BASE / "demo.html").write_text(render_demo(), encoding="utf-8", newline="\n")
    data = sample()
    conversations = []
    for r in data["recent"]:
        report = data["reports"][r["id"]]
        rows = []
        for t, info in zip(report["timeline"], data["checkup"][r["id"]]):
            i = t["index"]
            message = report["examples"][i]
            rows.append({**message, **t, "outcome": info["outcome"], "cause": info["cause"]})
        conversations.append(dict(id=r["id"], title=r["title"], folder=r["folder"],
                                  status=r["exampleCard"]["state"], usage=report["usage"], turns=rows))
    export = dict(demo=True, version="0.15.0", generated=data["generated"], conversations=conversations,
                  topics=data["topics"], pinned=data["pins"], shiftReasons=data["shiftReasons"],
                  tools=[dict(tool="Claude Code", model="DeepSeek", minutes_ago=45, uncached_input=680,
                              cached_input=320, output=220)])
    (HERE / "sample-data.json").write_text(json.dumps(export, ensure_ascii=False, indent=2)+"\n",encoding="utf-8",newline="\n")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pages", action="store_true", help="Build the online demo under dist/pages")
    if parser.parse_args().pages:
        build_site()
    else:
        build()
