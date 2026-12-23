"""Opt-in, single-shot CLI reviews. No subprocess runs during discovery.

An invocation uses the caller's current project and the vendor's own account,
policies and extensions. Review modes are not OS-level isolation.
"""
import json
import os
from pathlib import Path
import re
import subprocess

import token_hub


# Do not guess that an unrelated command named "agent" is Cursor.
_COMMANDS = {"codex": "codex", "claude": "claude", "gemini": "gemini", "cursor": "cursor-agent"}
_FLAGS = {
    "claude": ("-p", "--permission-mode", "plan", "--tools", "Read,Glob,Grep",
               "--strict-mcp-config", "--output-format", "json"),
    # In headless Gemini, exiting plan mode can automatically start implementation.
    # Keep ordinary confirmation rules in force. Stdin triggers headless mode.
    "gemini": ("--approval-mode", "default", "--output-format", "json"),
    "cursor": ("-p", "--mode", "ask", "--output-format", "json"),
}
_INVALID_MODEL = re.compile(
    r"^(?:sk-|gh[pousr]_|github_pat_|AIza|AKIA|Bearer[.:]|eyJ|__proto__$|constructor$|prototype$)"
    r"|://|@[^/]+\.[a-z]{2,}$|(?:^|[._:-])(?:api[_-]?key|password|secret|credential|access[_-]?token)(?:[._:-]|$)",
    re.I,
)


def _find(source):
    # Resolve only absolute PATH entries. Some Windows lookups implicitly search
    # the current project before PATH, which can select a local namesake.
    suffixes = (".exe", ".cmd", ".bat", ".ps1") if os.name == "nt" else ("",)
    for entry in os.environ.get("PATH", "").split(os.pathsep):
        folder = Path(entry.strip('"'))
        if not folder.is_absolute():
            continue
        for suffix in suffixes:
            path = folder / (_COMMANDS[source] + suffix)
            if suffix in (".cmd", ".bat") and any(c in str(path) for c in '%&|^!<>"\r\n'):
                continue
            if path.is_file() and os.access(path, os.X_OK):
                return path
    return None


def detect() -> dict:
    """Return basenames only. Presence says nothing about version or login."""
    return {k: path.name if (path := _find(k)) else None for k in _COMMANDS}


def _argv(source):
    if source not in _FLAGS:
        raise ValueError("终端复查支持 Claude Code、Gemini CLI 和 Cursor CLI。")
    path = _find(source)
    if not path:
        raise ValueError(f"未在 PATH 找到 {_COMMANDS[source]}，可复制指令到对应工具。")
    command = [str(path)]
    if os.name == "nt" and path.suffix.lower() == ".ps1":
        host = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32/WindowsPowerShell/v1.0/powershell.exe"
        command = [str(host), "-NoProfile", "-NonInteractive", "-File", str(path)]
    return [*command, *_FLAGS[source]]


def _row(model, usage, inputs, output, cached, write=None, thoughts=None, total=None):
    if not isinstance(usage, dict) or (model is not None and
            (not isinstance(model, str) or len(model) > 110 or _INVALID_MODEL.search(model))):
        raise ValueError("模型或用量格式无效")
    return dict(model=model, inputs=usage.get(inputs), output=usage.get(output),
                cached=usage.get(cached), write=usage.get(write), thoughts=usage.get(thoughts),
                total=usage.get(total))


def _usage(source, obj):
    """Prefer per-model data. Never add aggregates to the same models again."""
    model, usage = obj.get("model"), obj.get("usage")
    if source == "claude":
        models = obj.get("modelUsage")
        if models is None or models == {}:
            rows = [_row(model, usage, "input_tokens", "output_tokens", "cache_read_input_tokens",
                         "cache_creation_input_tokens", total="total_tokens")]
        else:
            rows = [_row(name, item, "inputTokens", "outputTokens", "cacheReadInputTokens",
                         "cacheCreationInputTokens", total="totalTokens") for name, item in models.items()]
    elif source == "gemini":
        models = obj["stats"]["models"]
        rows = [_row(name, item["tokens"], "input", "candidates", "cached",
                     thoughts="thoughts", total="total") for name, item in models.items()]
    else:
        rows = [_row(model, usage, "inputTokens", "outputTokens", "cacheReadTokens",
                     "cacheWriteTokens", "reasoningTokens", "totalTokens")]
    return {"source": source, "rows": token_hub.projected({"source": source, "rows": rows})}


def _decode(source, payload):
    try:
        obj = json.loads(payload.decode("utf-8-sig"))
    except (ValueError, RecursionError):
        raise ValueError("工具没有返回单份有效 JSON，请检查版本和输出格式。未自动重试。") from None
    key = "response" if source == "gemini" else "result"
    if (not isinstance(obj, dict) or obj.get("error") is not None or obj.get("is_error")
            or obj.get("type") == "error" or obj.get("status") in ("error", "failed")
            or str(obj.get("subtype", "")).startswith("error") or not isinstance(obj.get(key), str)):
        raise ValueError("工具报告失败或未返回可用结果。未自动重试。")
    # Terminal output is text, never executable control sequences.
    answer = re.sub(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]", "", obj[key].replace("\r\n", "\n")).strip()
    if not answer:
        raise ValueError("工具没有返回可显示的文字。未自动重试。")
    try:
        fields = _usage(source, obj)
    except (ValueError, AttributeError, TypeError, KeyError):
        fields = None
    return answer, fields


def invoke(source: str, prompt: str, *, timeout=600) -> tuple[str, dict | None]:
    """Send once, only after the caller confirms. No prompt in argv or error text."""
    if not isinstance(prompt, str) or not prompt.strip() or "\0" in prompt:
        raise ValueError("请提供有效的复查指令。")
    args = _argv(source)
    try:
        result = subprocess.run(
            args, input=(prompt + "\n").encode("utf-8"), stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, timeout=timeout, shell=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired:
        raise ValueError("等待工具超时。请求可能已经计入用量，未自动重试。") from None
    except (OSError, UnicodeError):
        raise ValueError("无法启动工具或传入指令，请检查命令行环境。未自动重试。") from None
    if result.returncode:
        raise ValueError(f"工具执行失败（退出码 {result.returncode}），请检查登录、目录信任和 CLI 版本。未自动重试。")
    return _decode(source, result.stdout)
