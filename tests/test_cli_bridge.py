"""Exercise stdio with synthetic reports only. No installed AI tool is invoked."""
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import cli_bridge as bridge


class CliBridge(unittest.TestCase):
    def test_detect_does_not_spawn_or_match_generic_agent_or_relative_path(self):
        with tempfile.TemporaryDirectory() as root, patch.object(subprocess, "run") as run:
            suffix = ".cmd" if os.name == "nt" else ""
            for name in ("agent", "gemini", "codex"):
                path = Path(root) / (name + suffix)
                path.touch()
                path.chmod(0o700)
            # Clearing the real process environment can drop empty Windows Git settings.
            with patch.object(os, "environ", dict(os.environ, PATH=root)):
                self.assertEqual(bridge.detect(), dict(
                    codex="codex"+suffix, claude=None, gemini="gemini"+suffix, cursor=None))
                with self.assertRaisesRegex(ValueError, "cursor-agent"):
                    bridge.invoke("cursor", "private")
            with patch.object(os, "environ", dict(os.environ, PATH="." + os.pathsep)):
                self.assertFalse(any(bridge.detect().values()))
            run.assert_not_called()

    def test_mock_vendor_process_reads_utf8_stdin_and_fixed_flags(self):
        # Even the Windows npm-style shim only sees a constant argument list.
        with tempfile.TemporaryDirectory(prefix="board test ") as root:
            base = Path(root)
            mock = base / "stub.py"
            mock.write_text(
                "import json, sys\n"
                "assert sys.argv[1:] == ['--approval-mode','default','--output-format','json']\n"
                "print(json.dumps({'response':sys.stdin.buffer.read().decode('utf8')}))\n",
                encoding="utf-8",
            )
            if os.name == "nt":
                stub = base / "gemini.cmd"
                stub.write_text('@echo off\n"' + sys.executable + '" -I -B "%~dp0stub.py" %*\n',
                                encoding="mbcs")
            else:
                stub = base / "gemini"
                stub.write_text('#!/bin/sh\nexec ' + shlex.quote(sys.executable) + ' -I -B '
                                + shlex.quote(str(mock)) + ' "$@"\n', encoding="utf-8")
                stub.chmod(0o700)
            prompt = '请检查 & %文本% / "引号"\n二行 <message>'
            with patch.object(bridge, "_find", return_value=stub):
                self.assertEqual(bridge.invoke("gemini", prompt, timeout=5), (prompt, None))

    def request(self, src, result):
        value = subprocess.CompletedProcess([], 0, stdout=json.dumps(result).encode("utf8"))
        with patch.object(bridge, "_find", return_value=Path("dummy.exe")), \
                patch.object(subprocess, "run", return_value=value) as run:
            out = bridge.invoke(src, "private\n测试")
        run.assert_called_once()
        argv, kwargs = run.call_args.args[0], run.call_args.kwargs
        self.assertNotIn("private", str(argv))
        self.assertEqual(kwargs["input"], "private\n测试\n".encode("utf8"))
        self.assertIs(kwargs["shell"], False)
        self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
        self.assertEqual(argv[-2:], ["--output-format", "json"])
        for flag in ("--force", "--yolo", "--trust", "--dangerously-skip-permissions", "--approve-mcps"):
            self.assertNotIn(flag, argv)
        self.assertIn(dict(claude="plan", gemini="default", cursor="ask")[src], argv)
        return out

    def test_claude_per_model_preferred_over_aggregate(self):
        answer, report = self.request("claude", dict(
            result="answer", usage=dict(input_tokens=999, output_tokens=77),
            modelUsage={"sample-model": dict(inputTokens=1, outputTokens=0,
                                              cacheReadInputTokens=2, cacheCreationInputTokens=3)}))
        self.assertEqual(answer, "answer")
        self.assertEqual(report, dict(source="claude", rows=[dict(
            model="sample-model", inputs=1, output=0, cached=2, write=3, total=None, thoughts=None)]))

    def test_claude_aggregate_without_model(self):
        _, report = self.request("claude", dict(
            result="response", modelUsage={}, usage=dict(input_tokens=0, output_tokens=1,
                                                        cache_read_input_tokens=2, cache_creation_input_tokens=0)))
        self.assertEqual(report["rows"], [dict(model=None, inputs=0, output=1, cached=2, write=0,
                                              total=None, thoughts=None)])

    def test_gemini_models_keep_raw_counts(self):
        stats = dict(models={"one": {"tokens": dict(input=10, cached=2, candidates=4, thoughts=9, total=23)},
                             "two": {"tokens": dict(input=1, candidates=0)}})
        _, report = self.request("gemini", dict(response="res", stats=stats))
        self.assertEqual(report["source"], "gemini")
        self.assertEqual(report["rows"], [
            dict(model="one", inputs=10, output=4, cached=2, write=None, thoughts=9, total=23),
            dict(model="two", inputs=1, output=0, cached=None, write=None, thoughts=None, total=None)])

    def test_cursor_counts_and_unrecognized_fields(self):
        _, report = self.request("cursor", dict(
            result="private", usage=dict(inputTokens=4, outputTokens=5, cacheReadTokens=10,
                                         cacheWriteTokens=0, reasoningTokens=3, extra="private")))
        self.assertEqual(report, dict(source="cursor", rows=[dict(
            model=None, inputs=4, output=5, cached=10, write=0, thoughts=3, total=None)]))

    def test_bad_counts_preserve_answer_and_never_retry(self):
        for change in [dict(model="sk-do-not-store"), dict(usage={"inputTokens": True, "outputTokens": 9}),
                       dict(usage={"inputTokens": 3}), dict(usage={"inputTokens": 0, "outputTokens": -1})]:
            obj = dict(result="answer", usage=dict(inputTokens=10, outputTokens=20))
            obj.update(change)
            self.assertEqual(self.request("cursor", obj), ("answer", None))
        for stats in (None, {"models": {"one": {}}}, {"models": []}):
            self.assertEqual(self.request("gemini", dict(response="yes", stats=stats)), ("yes", None))

    def test_failures_redact_details_and_do_not_retry(self):
        cases = [OSError("private"), subprocess.TimeoutExpired("private", 1),
                 subprocess.CompletedProcess([], 4, stdout=b"private", stderr=b"private"),
                 subprocess.CompletedProcess([], 0, stdout=b"private"),
                 subprocess.CompletedProcess([], 0, stdout=b'{"is_error":true,"result":"private"}'),
                 subprocess.CompletedProcess([], 0, stdout=b'{"result":"private","error":"private"}')]
        for case in cases:
            with patch.object(bridge, "_find", return_value=Path("fake.exe")), \
                    patch.object(subprocess, "run", side_effect=[case]) as run:
                with self.assertRaises(ValueError) as exc:
                    bridge.invoke("claude", "private")
                self.assertNotIn("private", str(exc.exception))
                run.assert_called_once()

    def test_unsupported_or_empty_request_never_starts(self):
        with patch.object(subprocess, "run") as run:
            for src, prompt in (("agent", "ask"), ("codex", "ask"), ("claude", " "), ("cursor", "\0")):
                with self.assertRaises(ValueError):
                    bridge.invoke(src, prompt)
            run.assert_not_called()

    @unittest.skipUnless(os.name == "nt", "Windows script launch")
    def test_windows_ps1_uses_file_without_command_or_policy_override(self):
        path = Path(r"C:\Program Files\tools\cursor-agent.ps1")
        with patch.object(bridge, "_find", return_value=path):
            command = bridge._argv("cursor")
        self.assertEqual(command[1:5], ["-NoProfile", "-NonInteractive", "-File", str(path)])
        self.assertNotIn("-Command", command)
        self.assertNotIn("-ExecutionPolicy", command)


if __name__ == "__main__":
    unittest.main()
