"""Interactive opt-in dispatcher. No browser request can execute a CLI."""
import argparse
from pathlib import Path
import sqlite3
import sys

import cli_bridge
import handoff
import linked_tasks
import portable


def _display(text):
    # Treat terminal output as plain text, including control sequences from tools.
    return "".join(ch if ch.isprintable() or ch in "\n\t" else " " for ch in text)


def run(root, key):
    task = next((t for t in portable.list_tasks(root) if t["id"] == key), None)
    if not task or task["status"] != "pending" or task["source"] == "codex":
        raise ValueError("请选择尚未开始的外部工具任务。Codex 请从看板复制指令。")
    name = linked_tasks.NAMES[task["source"]]
    command = cli_bridge.detect().get(task["source"])
    if not command:
        raise ValueError(f"未找到 {name}。可在看板复制指令到对应工具。")
    prompt = linked_tasks.instruction(task)
    print(f"即将调用 {name}（{command}），工作目录为 {_display(str(Path.cwd()))}。")
    print("工具将使用本机账号，可能产生费用，并可按原有权限读取项目或执行操作。")
    print("仅在信任的项目目录运行。只读要求属于任务指令，不能替代客户端的权限控制。")
    print("\n"+prompt+"\n")
    if input("确认以上工具、目录和内容，输入 RUN 才会发送，直接回车取消。\n> ").strip() != "RUN":
        print("已取消，任务仍可稍后执行。")
        return
    claimed = portable.claim(root, key)
    complete = False
    try:
        if task["source"] != claimed["source"] or prompt != linked_tasks.instruction(claimed):
            raise ValueError("任务已更改，请回看板核对。")
        result, usage = cli_bridge.invoke(task["source"], prompt)
        print("\n"+_display(result))
        portable.finish(root, key, usage)
        complete = True
    finally:
        if not complete:
            portable.finish(root, key, None, failed=True)
    print("\n"+("用量已回填。" if usage else "工具未提供完整用量，已保留待评价任务。")+"请在看板点「同步结果」。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="在当前项目目录执行一次明确选定的复查")
    parser.add_argument("id", help="看板任务编号")
    args = parser.parse_args()
    try:
        run(handoff.database().parent, args.id)
    except (KeyboardInterrupt, EOFError):
        sys.exit("已中断，不自动重试。")
    except (ValueError, OSError, sqlite3.Error) as exc:
        sys.exit("未完成复查。"+str(exc))
