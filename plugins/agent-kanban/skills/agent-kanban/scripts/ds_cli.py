"""Isolated, opt-in Windows profile for the official Claude Code CLI."""
from datetime import datetime, timezone
from getpass import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit
from urllib.request import getproxies

import cli_bridge
import handoff
import portable

TOOLS = Path(os.environ.get("AGENT_KANBAN_TOOLS") or Path(__file__).resolve().parents[5].parent / "agent-kanban-tools")
EXE = TOOLS / "claude-deepseek/2.1.353/claude.exe"
SHA256 = "133e0a0bcd1da2ce0184474e050d8976e76b8697e499b46b537adb4af905c9db"
BASE = "https://api.deepseek.com/anthropic"
MODEL = "deepseek-flash[1m]"
TEST = "Reply with HANDOFF_OK only."
CHECK_NAME = "deepseek-check.json"


def installed():
    return os.name == "nt" and EXE.is_file() and not EXE.is_symlink()


def verify():
    if not installed():
        raise ValueError("未找到独立版 Claude Code。")
    digest = hashlib.sha256()
    with EXE.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != SHA256:
        raise ValueError("程序版本或校验值已变更，未读取密钥或发送请求。")


def _environment(folder, token, check):
    allowed = {"WINDIR", "SYSTEMROOT", "LOCALAPPDATA", "APPDATA", "PATH", "PATHEXT",
               "COMSPEC", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "PROGRAMFILES",
               "PROGRAMDATA", "PROGRAMFILES(X86)", "USERNAME"}
    env = {k:v for k,v in os.environ.items() if k.upper() in allowed}
    env.update(TMP=str(folder), TEMP=str(folder), CLAUDE_CONFIG_DIR=str(folder/"settings"),
               ANTHROPIC_BASE_URL=BASE, ANTHROPIC_AUTH_TOKEN=token, ANTHROPIC_MODEL=MODEL,
               ANTHROPIC_DEFAULT_HAIKU_MODEL="deepseek-flash", ANTHROPIC_DEFAULT_SONNET_MODEL=MODEL,
               ANTHROPIC_DEFAULT_OPUS_MODEL=MODEL, CLAUDE_CODE_SUBAGENT_MODEL="deepseek-flash",
               CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1", DISABLE_AUTOUPDATER="1",
               CLAUDE_CODE_MAX_RETRIES="0", NO_PROXY="127.0.0.1,localhost",
               CLAUDE_CODE_MAX_OUTPUT_TOKENS="256" if check else "4096")
    if check:
        env["MAX_THINKING_TOKENS"] = "0"
    proxy = getproxies().get("https")
    if proxy:
        url = urlsplit(proxy)
        if url.hostname in ("localhost","127.0.0.1","::1") and url.scheme in ("http","https") and not url.username:
            env["HTTPS_PROXY"] = proxy
    return env


def invoke(token, prompt=None):
    check = prompt is None
    isolated = check
    args = [str(EXE), "-p", "--bare", "--no-session-persistence", "--strict-mcp-config",
            "--setting-sources", "", "--output-format", "json", "--max-turns", "1" if isolated else "6"]
    if check:
        args += ["--tools", "", "--system-prompt", "Only follow this connectivity check."]
    else:
        args += ["--tools", "Read,Glob,Grep", "--permission-mode", "plan"]
    with tempfile.TemporaryDirectory(prefix="runtime-", dir=EXE.parent.parent) as tmp:
        folder = Path(tmp)
        work = folder/"empty"
        work.mkdir()
        try:
            result = subprocess.run(args, input=((TEST if check else prompt)+"\n").encode(),
                                    cwd=work if isolated else Path.cwd(), env=_environment(folder,token,check),
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=90 if check else 480,
                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except subprocess.TimeoutExpired:
            raise ValueError("等待超时，请求可能已计入用量。请先核对平台记录。") from None
    if result.returncode:
        raw = result.stdout.lower()
        if b"401" in raw or b"authentication_error" in raw:
            raise ValueError("DeepSeek 未接受本次认证。请在本机核对 API Key。")
        if b"402" in raw or b"insufficient balance" in raw:
            raise ValueError("DeepSeek 提示余额不足。")
        raise ValueError("复查未完成，请检查网络、模型可用性和账号状态。")
    answer, usage = cli_bridge._decode("claude", result.stdout)
    if token in answer or token in json.dumps(usage):
        raise ValueError("返回内容异常，已停止显示和记录。")
    return answer, usage


def record_check(root, answer, usage):
    if answer.strip() != "HANDOFF_OK":
        raise ValueError("没有收到预期的 HANDOFF_OK，尚不能确认通过。")
    # Never persist a reply, request, model-supplied name or CLI log.
    row = usage["rows"][0] if usage and len(usage["rows"]) == 1 else {}
    record = dict(checked=datetime.now(timezone.utc).isoformat(), inputs=row.get("inputs"), output=row.get("output"))
    root.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=root, delete=False) as out:
        json.dump(record, out)
    os.replace(out.name, root/CHECK_NAME)


def check_status(root):
    path = root/CHECK_NAME
    try:
        if not path.is_file() or path.is_symlink() or path.stat().st_size > 512:
            return None
        record = json.loads(path.read_text(encoding="utf-8"))
        checked = datetime.fromisoformat(record["checked"]).isoformat()
        counts = {k:v for k in ("inputs","output") if type(v:=record.get(k)) is int and v>=0}
        return dict(checked=checked, **counts)
    except (OSError, ValueError, TypeError, KeyError, RecursionError):
        return None


def main(root, key):
    verify()
    if not sys.stdin.isatty() or sys.stdin is not sys.__stdin__:
        raise ValueError("请用本机交互终端运行。不要将密钥放进脚本或命令行。")
    task, prompt = None, None
    print(f"Claude Code  →  DeepSeek Flash    {BASE}")
    if key:
        import linked_tasks
        task = next((t for t in portable.list_tasks(root) if t["id"]==key), None)
        if not task or task["source"]!="claude" or task["status"]!="pending":
            raise ValueError("请选择待执行的 Claude Code 任务。")
        prompt = linked_tasks.instruction(task)
        print(f"项目目录为 {Path.cwd()}。可读取项目文件并发给 DeepSeek。只在可信项目中继续。\n{prompt}")
    else:
        print(f"连接测试使用空目录，关闭文件与命令工具。只发固定测试指令及客户端必要信息。\n{TEST}")
    print("这将使用你的 DeepSeek API 余额。按回车取消。")
    if input("确认执行请输入 RUN 并回车\n> ").strip() != "RUN":
        print("已取消，未发送。")
        return
    token = getpass("请粘贴 DeepSeek API Key 并回车（输入隐藏，仅本次使用）\n> ").strip()
    if not re.fullmatch(r"sk-[a-zA-Z0-9_-]{12,200}", token):
        raise ValueError("密钥格式不符，未发送。")
    if not task:
        answer, usage = invoke(token)
        record_check(root,answer,usage)
        print("连接通过，收到 HANDOFF_OK。可回看板点「同步结果」。")
        return
    saved = False
    claimed = portable.claim(root,key)
    try:
        if claimed["source"]!="claude" or linked_tasks.instruction(claimed)!=prompt:
            raise ValueError("任务已更改，未发送。")
        answer, usage = invoke(token,prompt)
        portable.finish(root,key,usage,deepseek=True)
        saved = True
        print("".join(ch if ch.isprintable() or ch in "\n\t" else " " for ch in answer))
        print("回看板点「同步结果」查看记录。")
    finally:
        if not saved:
            portable.finish(root,key,None,failed=True)


if __name__ == "__main__":
    try:
        if len(sys.argv)>2 or (len(sys.argv)==2 and not re.fullmatch("[0-9a-f]{32}",sys.argv[1])):
            raise ValueError("命令参数只允许任务编号。")
        main(handoff.database().parent, sys.argv[1] if len(sys.argv)>1 else None)
    except (KeyboardInterrupt,EOFError):
        sys.exit("已中断，没有自动重试。")
    except ValueError as exc:
        sys.exit(str(exc))
    except (OSError,sqlite3.Error):
        sys.exit("本地进程或存储暂不可用。请核对记录后再试。")
