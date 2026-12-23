"""Exercise the optional local profile without a network or account."""
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import ds_cli
import portable


class DeepSeek(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.counts = {"source":"claude", "rows":[{"model":"deepseek-flash[1m]","inputs":30,"output":4}]}

    def test_isolated_child(self):
        initial = dict(os.environ, ANTHROPIC_API_KEY="unused", CLAUDE_CODE_OAUTH_TOKEN="unused",
                       ANTHROPIC_BASE_URL="unused", DEEPSEEK_API_KEY="unused")
        with patch.object(os,"environ",initial), patch.object(ds_cli,"getproxies",return_value={}):
            env = ds_cli._environment(self.root,"fixture",True)
            self.assertNotIn("unused",env.values())
            self.assertEqual(env["ANTHROPIC_BASE_URL"],"https://api.deepseek.com/anthropic")
            self.assertEqual(env["ANTHROPIC_AUTH_TOKEN"],"fixture")
            self.assertEqual(env["CLAUDE_CODE_MAX_RETRIES"],"0")
            self.assertEqual(os.environ["ANTHROPIC_BASE_URL"],"unused")

    def test_only_explicit_confirmation_prompts(self):
        with patch.object(ds_cli,"verify"), patch.object(sys.stdin,"isatty",return_value=True), \
                patch.object(ds_cli,"getpass") as read, patch("builtins.input",return_value=""), \
                patch("builtins.print"), patch.object(ds_cli,"invoke") as invoke:
            ds_cli.main(self.root,None)
            read.assert_not_called()
            invoke.assert_not_called()

    def test_check_never_persists_the_response(self):
        with self.assertRaises(ValueError):
            ds_cli.record_check(self.root,"other answer",self.counts)
        self.assertIsNone(ds_cli.check_status(self.root))
        ds_cli.record_check(self.root,"HANDOFF_OK",self.counts)
        self.assertEqual(ds_cli.check_status(self.root)["output"],4)
        self.assertNotIn("HANDOFF_OK",(self.root/ds_cli.CHECK_NAME).read_text())
        self.assertFalse(portable.list_tasks(self.root))

    def test_service_is_a_separate_comparison_group(self):
        def example(via):
            attrs=dict(source="claude",title="sample",kind="资料整理",scope="test",difficulty="normal",mode="save")
            key=portable.change(self.root,"new_task","",attrs)
            portable.claim(self.root,key)
            portable.finish(self.root,key,self.counts,deepseek=via)
            portable.change(self.root,"task_rate",key,"ok")
            return portable.list_tasks(self.root)[0]
        for _ in range(3):
            example(True)
        self.assertIsNone(example(False)["baseline"])
        fourth=example(True)
        self.assertEqual((fourth["service"],fourth["baseline"],fourth["n"]),("DeepSeek",4,3))
