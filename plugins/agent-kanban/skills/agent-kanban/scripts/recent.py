"""Read the current account's local Codex chat index. Never open transcripts."""
from contextlib import contextmanager
import json
from pathlib import Path, PureWindowsPath
from functools import lru_cache
import os
import shutil
import subprocess
import threading
import uuid


@lru_cache(maxsize=1)
def _desktop_cli():
    """Explorer may not inherit the Codex desktop terminal's PATH."""
    if os.name != "nt":
        return None
    ps = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    command = ("[Console]::OutputEncoding=[Text.Encoding]::UTF8;"
               "Get-AppxPackage -Name OpenAI.Codex | "
               "Where-Object { $_.PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' } | "
               "Select-Object -First 1 -ExpandProperty InstallLocation")
    try:
        result = subprocess.run([str(ps), "-NoProfile", "-NonInteractive", "-Command", command],
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=8,
                                creationflags=subprocess.CREATE_NO_WINDOW, check=True)
        folder = Path(result.stdout.decode("utf-8-sig").strip())
        cli = folder / "app/resources/codex.exe"
        if folder.is_absolute() and cli.is_file():
            return str(cli)
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return None


def codex_executable():
    return shutil.which("codex") or _desktop_cli()


@contextmanager
def _server():
    # thread_stats._lookup is scoped to thread/read and redacts all names and cursors.
    executable = codex_executable()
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
            response = json.loads(line)
            if not isinstance(response, dict) or response.get("id") != number:
                continue
            if "error" in response or not isinstance(response.get("result"), dict):
                raise ValueError("Codex 未能读取当前账号的本地对话索引，请检查客户端版本和登录状态。")
            return response["result"]
        raise ValueError("Codex 未返回对话索引或查询超时。")

    try:
        call("initialize", {"clientInfo": {"name": "handoff_recent", "version": "0.3.0"},
                            "capabilities": {"experimentalApi": True}}, 1)
        call("initialized", {})
        yield call
    finally:
        timer.cancel()
        try:
            proc.stdin.close()
            proc.wait(timeout=2)
        except (OSError, subprocess.TimeoutExpired):
            proc.kill()
            proc.wait()
        proc.stdout.close()


def _folder(cwd):
    if not isinstance(cwd, str) or not cwd.strip():
        return ""
    path = PureWindowsPath(cwd)
    if path.name:
        return path.name
    # Drive roots should retain D: but not UNC hosts or extended-length prefixes.
    if path.drive.endswith(":"):
        return path.drive[-2:]
    return "/" if path.root else ""


def _chat(row):
    if not isinstance(row, dict):
        raise ValueError("Codex 返回了无效的对话条目。")
    value = row.get("id")
    try:
        key = str(uuid.UUID(value)) if isinstance(value, str) else None
    except ValueError:
        key = None
    if not key or key != value.lower():
        raise ValueError("Codex 返回了无效的对话 UUID。")
    updated = row.get("updatedAt")
    if type(updated) is not int or updated < 0:
        raise ValueError("Codex 返回了无效的对话更新时间。")
    name, model, effort = row.get("name"), row.get("model"), row.get("reasoningEffort")
    return {"id": key, "title": name if isinstance(name, str) and name.strip() else "未命名对话",
            "folder": _folder(row.get("cwd")), "model": model if isinstance(model, str) else None,
            "effort": effort if isinstance(effort, str) else None, "updated": updated}


def list_chats(limit=100):
    """Return up to 500 distinct, non-archived chats, in server update order."""
    if type(limit) is not int or limit < 1:
        raise ValueError("对话数量必须为正整数。")
    limit = min(limit, 500)
    result, cursors = {}, set()
    cursor = None
    try:
        with _server() as call:
            while len(result) < limit:
                params = {"limit": min(100, limit - len(result)), "currentAccountOnly": True,
                          "useStateDbOnly": True, "sortKey": "updated_at", "archived": False}
                if cursor is not None:
                    params["cursor"] = cursor
                page = call("thread/list", params, 2 + len(cursors))
                rows = page.get("data")
                if not isinstance(rows, list):
                    raise ValueError("Codex 返回的对话索引格式不正确。")
                for row in rows:
                    chat = _chat(row)
                    result.setdefault(chat["id"], chat)
                    if len(result) == limit:
                        break
                cursor = page.get("nextCursor")
                if cursor is None or cursor == "" or len(result) == limit:
                    break
                if not isinstance(cursor, str) or cursor in cursors or len(cursors) >= 499:
                    raise ValueError("Codex 返回的对话分页标识无效或重复。")
                cursors.add(cursor)
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError, UnicodeError, RecursionError):
        raise ValueError("读取 Codex 本地对话索引失败，请检查客户端是否可用。") from None
    return list(result.values())
