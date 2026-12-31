import base64
import json
from pathlib import Path
import re
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "examples"))
import build_demo


class OfflineDemoTest(unittest.TestCase):
    def test_distributed_page_contains_only_expected_fixture(self):
        page=(ROOT / "demo.html").read_text(encoding="utf-8")
        encoded=re.search(r"atob\('([A-Za-z0-9+/=]+)'\)",page).group(1)
        actual=json.loads(base64.b64decode(encoded))
        self.assertEqual(actual,json.loads(json.dumps(build_demo.sample())))
        self.assertIn("connect-src 'none'",page)
        for operation in ("fetch(", "file:///", "codex://", "window.openai", "sessionStorage",
                          "localStorage", 'type="file"', "XMLHttpRequest", ".arrayBuffer()", "./action"):
            self.assertNotIn(operation,page)
        self.assertTrue(all(id.startswith("sample-") for id in actual["reports"]))

    def test_pages_has_the_same_fictional_data_and_no_local_connection(self):
        page = build_demo.render_site()
        self.assertEqual(build_demo.render_demo(), (ROOT / "demo.html").read_text(encoding="utf-8"))
        encoded = re.search(r"atob\('([A-Za-z0-9+/=]+)'\)", page).group(1)
        self.assertEqual(json.loads(base64.b64decode(encoded)), json.loads(json.dumps(build_demo.sample())))
        for text in ("connect-src 'none'", "form-action 'none'", "在线演示", "Online demo",
                     "GitHub ↗", "no-referrer", "Reload to reset", "刷新后重置"):
            self.assertIn(text, page)
        self.assertEqual(re.findall(r'https?://[^"]+', page), [
            "https://nickfast2025.github.io/agent-kanban/",
            "https://nickfast2025.github.io/agent-kanban/en/preview.png",
            "https://nickfast2025.github.io/agent-kanban/",
            "https://github.com/nickfast2025/agent-kanban",
        ])
        for text in ("fetch(", "file:///", "codex://", "window.openai", "sessionStorage",
                     "localStorage", 'type="file"', "XMLHttpRequest", ".arrayBuffer()", "./action"):
            self.assertNotIn(text, page)

    def test_bilingual_demo_covers_all_fictional_content(self):
        data = build_demo.sample()
        keys = {topic["name"] for topic in data["topics"]}
        for chat in data["recent"]:
            keys.update((chat["title"], chat["folder"], chat["exampleCard"]["next"], chat["exampleCard"]["done"]))
            for turn in data["reports"][chat["id"]]["examples"].values():
                keys.update(turn[k] for k in ("user", "final", "phase", "text", "topic"))
        self.assertEqual(set(data["sampleEnglish"]), keys)
        for en in data["sampleEnglish"].values():
            self.assertTrue(en.strip())
            self.assertNotRegex(en, r"[一-鿿]")
        self.assertEqual(data["sampleEnglish"]["菜单搜索"], "Menu search")

    def test_topic_details_keep_timeline_without_duplicate_sources_or_handoff(self):
        page=(ROOT / "demo.html").read_text(encoding="utf-8")
        for removed in ("移除关联", "准备换窗口继续", "复制交接摘要", "topic-copy", "topic-remove"):
            self.assertNotIn(removed,page)
        for keep in ("查看原文", "微调", "主题用量", "自动换挡建议"):
            self.assertIn(keep,page)

    def test_lanes_respect_browser_theme(self):
        page=(ROOT / "demo.html").read_text(encoding="utf-8")
        self.assertNotIn("color-scheme:only dark",page)
        self.assertNotIn("color-scheme:only light",page)

    def test_lite_trip_includes_three_chats_but_excludes_unlinked_turns(self):
        demo = build_demo.sample()["travel"]
        topic = demo["topics"][0]
        self.assertEqual(topic["name"], "成都旅行")
        self.assertEqual(demo["sampleEnglish"][topic["name"]], "Chengdu trip")
        turns = [(part["thread"], i) for part in topic["parts"] for i in part["indexes"]]
        self.assertEqual(turns, [(f"sample-trip-{i}", 1) for i in (1, 2, 3)])
        original = [demo["reports"][t]["examples"][i] for t, i in turns]
        self.assertEqual([r["phase"] for r in original], ["机票", "景点", "酒店"])
        self.assertEqual([r["stamp"] for r in original], sorted(r["stamp"] for r in original))
        self.assertIn("09:30", original[0]["final"])
        self.assertIn("第二天上午", original[1]["final"])
        self.assertIn("下午两点", original[2]["final"])
        self.assertIn("2 PM", demo["sampleEnglish"][original[2]["final"]])
        self.assertNotIn(("sample-trip-3", 2), turns)
        self.assertEqual(demo["reports"]["sample-trip-3"]["timeline"][1]["total_tokens"], 1390)
        self.assertNotIn(("sample-trip-1", 2), turns)
        self.assertEqual(sum(r["usage"]["total_tokens"] for r in demo["reports"].values()), 25100)
        self.assertEqual(sum(demo["reports"][t]["timeline"][i-1]["total_tokens"] for t,i in turns), 23010)
        for r in demo["reports"].values():
            for turn in r["examples"].values():
                for key in ("topic","phase","user","final","text"):
                    self.assertTrue(demo["sampleEnglish"][turn[key]])

    def test_demo_conversations_and_totals(self):
        data=build_demo.sample()
        self.assertEqual(len(data["reports"]),6)
        self.assertEqual(len(data["topics"]),4)
        self.assertEqual(sum(t["turns"] for t in data["reports"].values()),17)
        self.assertEqual(sum(t["usage"]["total_tokens"] for t in data["reports"].values()),160880)
        topic=data["topics"][0]
        self.assertEqual(len({part["thread"] for part in topic["parts"]}),2)
        touched={(p["thread"],i) for p in topic["parts"] for i in p["indexes"]}
        self.assertEqual(sum(data["reports"][k]["timeline"][i-1]["total_tokens"] for k,i in touched),43781)

    def test_standalone_records_are_consistent(self):
        payload=json.loads((ROOT/"examples/sample-data.json").read_text(encoding="utf-8"))
        self.assertTrue(payload["demo"])
        for r in payload["conversations"]:
            self.assertEqual(r["usage"]["total_tokens"],sum(t["total_tokens"] for t in r["turns"]))
            for t in r["turns"]:
                self.assertLessEqual(t["cached_input_tokens"],t["input_tokens"])
                self.assertEqual(t["input_tokens"]+t["output_tokens"],t["total_tokens"])
