"""Tie selected Codex readings and opt-in CLI jobs to the same local task board."""
import hashlib
from pathlib import Path
import re
import sqlite3
import sys

import insights
import portable
import cli_bridge
import ds_cli


NAMES = {"codex": "Codex", "claude": "Claude Code", "gemini": "Gemini CLI", "cursor": "Cursor CLI"}
MODES = {"save": "节省", "balance": "均衡", "deep": "深度"}
STRATEGIES = {
    "save": "优先查新增变化和必要证据，遇到异常再展开。简短汇报，保留必要验证。",
    "balance": "先查当前状态和相关材料，遇到疑点再补充上下文。列出结论和待确认项。",
    "deep": "复核相关历史、边界条件和风险，交叉核对证据。说明验证范围和未解决项。",
}
ACTIONS = {"new_task", "task_usage", "task_codex", "task_rate", "task_done", "delete_task", "task_sync"}


def instruction(task):
    mode = task["mode"]
    if mode == "unspecified":
        return (f'已确认任务「{task["kind"]}」。\n原始要求是「{task["title"]}」。\n'
                f'以这次确认的要求为准「{task["scope"]}」。\n'
                '只使用我提供或指定的材料。不要修改文件、提交、推送或联系他人。')
    if task.get("kind") == "周报整理":
        strategy = "" if task["scope"].startswith("只") else STRATEGIES[mode]
        return (f'已确认任务「周报整理」。请整理周报草稿。{strategy}\n'
                f'原始要求是「{task["title"]}」。以这次确认的要求为准「{task["scope"]}」。\n'
                '只使用我提供或指定的材料，时间范围不明时先问我。缺少依据的内容标为待确认。'
                '不要修改文件或对外发送。')
    return (f'请以{MODES[mode]}模式只读复查。{STRATEGIES[mode]}\n'
            f'要核对的任务是「{task["title"]}」。\n请核实是否满足「{task["scope"]}」，并给出依据。\n'
            '不要修改文件、提交、推送或联系他人。缺少资料时，请说明还需要我提供什么。')


def _quoted(value):
    return "'" + str(value).replace("'", "''") + "'"


def populate(root, data, live):
    data["tools"] = cli_bridge.detect()
    data.pop("trial", None)
    data["deepseek"] = None
    if live and ds_cli.installed():
        ds_cmd = f"& {_quoted(sys.executable)} -B {_quoted(Path(ds_cli.__file__).resolve())}"
        data["deepseek"] = dict(check=ds_cli.check_status(root), command=ds_cmd)
    data["linked"] = []
    try:
        tasks = portable.list_tasks(root)
        for task in tasks:
            if task["status"] == "pending":
                task["prompt"] = instruction(task)
                if data["deepseek"] and task["source"] == "claude" and re.fullmatch("[0-9a-f]{32}", task["id"]):
                    task["dsCommand"] = f'{ds_cmd} {task["id"]}'
                if live and task["source"] != "codex" and data["tools"].get(task["source"]):
                    runner = Path(__file__).resolve().with_name("run_task.py")
                    if re.fullmatch("[0-9a-f]{32}", task["id"]):
                        task["command"] = f'& {_quoted(sys.executable)} -B {_quoted(runner)} {task["id"]}'
        data["linked"] = tasks
    except (sqlite3.Error, OSError, ValueError, KeyError):
        data["warnings"].append("多工具任务暂不可读，请检查本机记录。")


def codex_usage(data, fields):
    """Only server-held measurements may count as local Codex activity."""
    if not isinstance(fields, dict) or not isinstance(fields.get("thread"), str):
        raise ValueError("请选择已读取用量的对话")
    thread = fields["thread"]
    report = data.get("reports", {}).get(thread)
    a, b = fields.get("first"), fields.get("last")
    if not report or type(a) is not int or type(b) is not int or not 1 <= a <= b <= report["turns"] or b-a >= 100:
        raise ValueError("请选择本次任务的 1 至 100 个连续轮次")
    rows, seen = {}, set()
    for row in report.get("timeline", []):
        if not a <= row["index"] <= b:
            continue
        part = insights._complete_turn(row)
        if not part or part["index"] in seen:
            raise ValueError("所选轮次未完成或用量不完整，请核对范围")
        seen.add(part["index"])
        model = part["model"]
        usage = rows.setdefault(model, dict(model=model, inputs=0, cached=0, output=0))
        usage["inputs"] += part["input"] + part["cached"]
        usage["cached"] += part["cached"]
        usage["output"] += part["output"]
    if len(seen) != b-a+1:
        raise ValueError("这些轮次的用量不全，请先刷新对话")
    keys = [hashlib.sha256(f'codex:{thread.casefold()}:{i}'.encode()).hexdigest() for i in sorted(seen)]
    return dict(source="codex", rows=list(rows.values()), turn_keys=keys,
                digest=hashlib.sha256("".join(keys).encode()).hexdigest())


def change(root, data, action, key, fields):
    if action == "task_sync":
        return
    if action == "task_codex":
        action, fields = "task_usage", codex_usage(data, fields)
    elif action == "task_usage":
        if not isinstance(fields, dict) or fields.get("source") not in ("claude", "gemini", "cursor"):
            raise ValueError("外部用量需来自对应的工具。Codex 请选择本机对话。")
        fields = {k: fields.get(k) for k in ("source", "rows", "digest")}
    if action not in ACTIONS:
        raise ValueError("未知任务操作")
    return portable.change(root, action, key, fields)
