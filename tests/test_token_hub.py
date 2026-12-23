"""Synthetic usage only. All persisted preferences live under a temporary root."""
from datetime import datetime
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import token_hub as hub


def turn(index, **changes):
    entry = dict(index=index, model="example", effort="high", status="completed",
                 input_tokens=100, cached_input_tokens=70, output_tokens=20,
                 total_tokens=120, reasoning_output_tokens=5)
    entry.update(changes)
    return entry


def window(**changes):
    fields = dict(first=1, last=2, scope="  Run the same fixture  ", difficulty="normal")
    fields.update(changes)
    return fields


def usage(source="claude", **changes):
    row = dict(model="example/model-1.0", inputs=125, output=0)
    row.update(changes)
    return dict(source=source, rows=[row])


class TokenHub(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve() / "临时 测试"
        self.card = {"key": "topic:first", "thread": "test-thread"}
        self.other = {"key": "topic:second", "thread": "test-thread"}
        self.report = {"turns": 4, "timeline": [turn(i) for i in range(1, 5)]}
        self.data = {
            "board": [self.card, self.other],
            "reports": {"test-thread": self.report},
            "ratings": {"cards": {"topic:first": {"kind": "review"}, "topic:second": {"kind": "edit"}}},
            "warnings": [],
        }
        self.ratings = Mock()
        self.ratings.build.return_value = self.data["ratings"]
        stub = patch.dict(sys.modules, {"ratings": self.ratings})
        stub.start()
        self.addCleanup(stub.stop)

    def change(self, action, key, fields=None):
        hub.change(self.root, self.data, action, key, fields)

    def test_empty_preferences_do_not_create_storage(self):
        self.assertEqual(hub.preferences(self.root), ({}, [], {}))
        self.assertFalse(self.root.exists())

    def test_instant_ranges_check_identity_counts_and_completeness(self):
        def check(a,b):
            payload=dict(reference=self.card["key"],left=a,right=b)
            hub.change_pair(self.root,self.data,"save_pair",self.card["key"],payload)
        good=dict(first=1,last=1,expected=50)
        for bad in [good,{},dict(first=True,last=2,expected=100),dict(first=2,last=1,expected=0),
                    dict(first=4,last=5,expected=50),dict(first=2,last=3,expected=99)]:
            with self.assertRaises(ValueError):
                check(good,bad)
        for change in [dict(status="aborted"),dict(status="open"),dict(input_tokens=None),
                       dict(cached_input_tokens=101),dict(model="mixed"),dict(index=3)]:
            self.report["timeline"][1]=turn(2,**change) if "index" not in change else turn(3)
            with self.assertRaises(ValueError):
                check(good,dict(first=2,last=2,expected=50))
        self.assertFalse(hub.pair_history(self.root,self.data))
        self.assertFalse(self.root.exists())

    def test_instant_across_reports_contains_only_verified_counters(self):
        self.other["thread"]="second"
        self.data["reports"]["second"]=dict(turns=1,timeline=[turn(1,output_tokens=5,total_tokens=105)])
        fields=dict(reference=self.other["key"],left=dict(first=1,last=1,expected=35,notes="discard"),
                    right=dict(first=1,last=1,expected=50,output=99))
        hub.change_pair(self.root,self.data,"save_pair",self.card["key"],fields)
        pair=hub.pair_history(self.root,self.data)[0]
        self.assertFalse(pair["same"])
        self.assertNotIn("discard",str(pair))
        self.assertEqual((pair["left"]["fresh"],pair["right"]["output"]),(35,20))
        self.report["timeline"][0]["output_tokens"]=600
        self.assertEqual(hub.pair_history(self.root,self.data)[0]["right"]["output"],20)
        self.assertFalse(hub.pair_history(self.root,dict(board=[self.card])))
        self.assertFalse(hub.preferences(self.root)[0])

    def test_projected_native_counts_only_zero_and_missing_are_different(self):
        for source in ("claude", "gemini", "cursor"):
            fields = usage(source, cached=0, write=35, thoughts=None, prompt="discard", path="discard")
            fields["rows"].append(dict(inputs=0, output=20, thoughts=5, total=20))
            self.assertEqual(hub.projected(fields), [
                dict(model="example/model-1.0", inputs=125, output=0, cached=0, write=35,
                     thoughts=None, total=None),
                dict(model=None, inputs=0, output=20, cached=None, write=None, thoughts=5, total=20),
            ])
        limit = dict(source="claude", rows=[dict(inputs=10**13, output=0)] * 24)
        self.assertEqual(len(hub.projected(limit)), 24)

    def test_only_claude_accepts_one_terminal_context_tag(self):
        for model in ("deepseek-flash[1m]", "a"*106+"[1M]"):
            self.assertEqual(hub.projected(usage(model=model))[0]["model"], model)
            for source in ("gemini", "cursor"):
                with self.subTest(source=source, model=model), self.assertRaises(ValueError):
                    hub.projected(usage(source, model=model))
        for model in ("a"*107+"[1m]", "demo[1m]x", "demo[1m][1M]", "[1m]", "demo[]", "demo[2m]",
                      "demo[1m]\n", "sk-example", "demo.secret[1M]", "name@example.invalid[1m]",
                      "constructor[1m]", "https://invalid[1m]", "api_key[1M]"):
            with self.subTest(model=model), self.assertRaises(ValueError):
                hub.projected(usage(model=model))

    def test_rejected_import_rows_do_not_persist_partial_data(self):
        invalid = [None, [], {}, usage("other"), dict(source="gemini", rows=[]),
                   dict(source="cursor", rows=[dict(inputs=3, output=7)] * 25),
                   dict(source="cursor", rows=[dict(inputs=1, output=1), {}]),
                   dict(source="claude", rows=[42]), usage(model="bad model"),
                   usage(model="a"*111), usage(inputs=None), usage(output=None)]
        for name in ("inputs", "output", "cached", "write", "thoughts", "total"):
            for value in (True, -1, 1.2, "2", 10**13 + 1):
                invalid.append(usage(**{name: value}))
        for fields in invalid:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                self.change("import", "a"*64, fields)
        self.assertEqual(hub.preferences(self.root), ({}, [], {}))

    def test_window_replacement_and_forget_are_per_card(self):
        hub.set_window(self.root, self.card, self.report, window())
        self.change("window", "topic:first", window(first=2, last=3, difficulty="hard"))
        self.change("window", "topic:second", window(first=4, last=4))
        windows, _, _ = hub.preferences(self.root)
        self.assertEqual(set(windows), {"topic:first", "topic:second"})
        self.assertEqual(windows["topic:first"], dict(thread="test-thread", first=2, last=3,
                                                     scope="Run the same fixture", difficulty="hard"))
        self.change("forget_window", "topic:first")
        self.assertEqual(hub.preferences(self.root)[0], {"topic:second": windows["topic:second"]})

    def test_rejected_window_does_not_replace_last_valid_selection(self):
        self.change("window", "topic:first", window())
        before = hub.preferences(self.root)
        for fields in [None, {}, window(first=True), window(last=2.0), window(first=0), window(first=3),
                       window(last=5), window(scope=" "), window(scope="two\nlines"),
                       window(scope="x"*65), window(difficulty="unknown")]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                self.change("window", "topic:first", fields)
        for card, summary in [({}, self.report), (self.card, None)]:
            with self.assertRaises(ValueError):
                hub.set_window(self.root, card, summary, window())
        self.assertEqual(hub.preferences(self.root), before)

    def test_window_requires_exactly_one_complete_measurement_for_each_index(self):
        for timeline in [
            [turn(1)], [turn(1), turn(1)], [turn(1), turn(2), turn(2)],
            [turn(1), turn(2, status="aborted")], [turn(1), turn(2, status="open")],
            [turn(1), turn(2, model="mixed")], [turn(1), turn(2, output_tokens=None)],
        ]:
            with self.subTest(timeline=timeline), self.assertRaises(ValueError):
                hub.set_window(self.root, self.card, dict(turns=2, timeline=timeline), window())
        self.assertEqual(hub.preferences(self.root)[0], {})

    def test_window_at_most_100_inclusive_turns(self):
        report = dict(turns=101, timeline=[turn(i) for i in range(1, 102)])
        hub.set_window(self.root, self.card, report, window(first=2, last=101))
        with self.assertRaises(ValueError):
            hub.set_window(self.root, self.card, report, window(first=1, last=101))
        self.assertEqual(hub.preferences(self.root)[0]["topic:first"]["first"], 2)

    def test_import_duplicate_key_cannot_replace_or_relabel_previous_snapshot(self):
        key, other = "a"*64, "b"*64
        self.change("import", key, usage(prompt="private-text"))
        original = hub.preferences(self.root)[1]
        self.assertEqual(len(original), 1)
        self.assertNotIn("private-text", str(original))
        self.assertIsNotNone(datetime.fromisoformat(original[0]["saved"]).tzinfo)
        for payload in (usage(), usage("gemini", inputs=550)):
            with self.assertRaises(ValueError):
                self.change("import", key, payload)
            self.assertEqual(hub.preferences(self.root)[1], original)
        self.change("import", other, usage("cursor"))
        self.assertEqual({item["key"] for item in hub.preferences(self.root)[1]}, {key, other})
        self.change("remove_import", other)
        self.assertEqual(hub.preferences(self.root)[1], original)
        self.change("remove_import", key)
        self.assertEqual(hub.preferences(self.root)[1], [])
        self.change("import", key, usage())
        self.assertEqual(hub.preferences(self.root)[1][0]["key"], key)

    def test_override_is_per_task_kind_and_auto_only_clears_selected_kind(self):
        self.change("override", "review", "save")
        self.change("override", "edit", "deep")
        self.change("override", "review", "balance")
        self.assertEqual(hub.preferences(self.root)[2], {"review": "balance", "edit": "deep"})
        self.change("override", "review", "auto")
        self.assertEqual(hub.preferences(self.root)[2], {"edit": "deep"})
        self.change("override", "edit", "auto")
        self.assertEqual(hub.preferences(self.root)[2], {})

    def test_unknown_actions_keys_or_votes_do_not_change_data(self):
        for action, key, fields in [
            ("window", "topic:other", window()), ("forget_window", "topic:other", None),
            ("rate", "topic:unknown", "ok"), ("rate", "topic:first", "invalid"),
            ("override", "unknown", "balance"), ("override", "review", "unknown"),
            ("import", "a"*63, usage()), ("import", "g"*64, usage()),
            ("remove_import", "a"*65, None), ("unexpected", "a"*64, None),
        ]:
            with self.subTest(action=action, key=key), self.assertRaises(ValueError):
                self.change(action, key, fields)
        self.ratings.set_vote.assert_not_called()
        self.assertEqual(hub.preferences(self.root), ({}, [], {}))
        self.change("rate", "topic:first", "miss")
        self.ratings.set_vote.assert_called_once_with(self.root, self.data, "topic:first", "miss")

    def test_old_windows_do_not_reassign_turns_or_double_count_usage(self):
        self.change("window", "topic:first", window())
        self.change("window", "topic:second", window(first=2, last=4))
        self.change("override", "edit", "deep")
        self.card.update(turns=[3], readings=[dict(index=3)])
        hub.enrich(self.root, self.data)
        self.assertEqual(self.card["turns"], [3])
        self.assertEqual(self.card["readings"], [dict(index=3)])
        self.assertNotIn("window",self.card)
        self.assertNotIn("readings",self.other)
        self.assertEqual(len(hub.preferences(self.root)[0]), 2)
        self.assertEqual(self.data["overrides"], {"edit":"deep"})
        total = self.data["periods"]["all"]
        self.assertEqual((total["count"], total["threads"], total["fresh"]), (4, 1, 200))
        self.assertEqual(self.data["warnings"], [])

    def test_old_window_not_applied_to_new_thread_with_same_card_key(self):
        self.change("window", "topic:first", window())
        self.card["thread"] = "other-thread"
        self.data["reports"]["other-thread"] = self.report
        hub.enrich(self.root, self.data)
        self.assertNotIn("window", self.card)
        self.assertNotIn("readings", self.card)


if __name__ == "__main__":
    unittest.main()
