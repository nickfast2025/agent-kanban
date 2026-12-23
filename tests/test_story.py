import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"plugins/agent-kanban/skills/agent-kanban/scripts"))
import story
import workspace
import project_split
from live_board import Session


from synthetic_projects import use_synthetic_projects as setUpModule


class TopicStory(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.thread="00000000-0000-4000-8000-000000000001"
        self.key="project:demo"
        self.card=dict(key=self.key,kind="project",thread=self.thread,done="已交付",turns=[7,8],
                       draft=dict(trail=[dict(phase="验证",text="已交付",index=3)]))
        self.data=dict(board=[self.card],topics=[],reports={},recent=[dict(id=self.thread)],revision="rev")
        self.data["stories"]=story.build(self.root,self.data)
        self.step=self.data["stories"][self.key][0]
        self.session=Session(self.root/"handoff.sqlite3",None)
        self.session.data=self.data

    def test_scope_and_lifecycle(self):
        before=json.dumps(self.card)
        self.session.apply(dict(action="story_edit",key=self.key,revision="rev",
                                fields=dict(id=self.step["id"],phase="检查",text="待复查")))
        updated=story.build(self.root,self.data)[self.key][0]
        self.assertEqual((updated["phase"],updated["text"],updated["indexes"]),("检查","待复查",[3]))
        self.assertEqual(json.dumps(self.card),before)
        with self.assertRaises(ValueError):
            self.session.apply(dict(action="story_edit",key=self.key,revision="rev",
                                    fields=dict(id=self.step["id"],reset=True)))
        story.revise(self.root,updated,{"reset":True})
        self.assertEqual(story.build(self.root,self.data)[self.key][0],self.step)

    def test_source_is_bound_to_card_and_turn(self):
        with patch.object(project_split,"read") as read:
            for i in [0,1,True,7,8,"3",None]:
                with self.assertRaises(ValueError):
                    story.source(self.data,self.step,{"index":i})
            with self.assertRaises(ValueError):
                story.find(self.data,"wrong",dict(id=self.step["id"]))
            self.data["recent"]=[]
            with self.assertRaises(ValueError):
                story.source(self.data,self.step,{"index":3})
            read.assert_not_called()

    def test_only_selected_turn_and_safe_lines(self):
        messages=[("user",1,0,"Unrelated"),("signal",3,None,"Internal"),
                  ("final",3,2,"**已交付**\n密码示例\n~~~\nprivate code\n~~~"),
                  ("user",4,3,"Other topic")]
        self.step["anchor"]=project_split.line_id("已交付")
        with patch.object(project_split,"read",side_effect=lambda tid,excerpt:excerpt(messages)):
            got=story.source(self.data,self.step,dict(index=3))
        self.assertEqual(got["quotes"],[dict(role="final",text="**已交付**",mark=0)])
        self.assertNotIn("**已交付**",str(self.data))

    def test_opening_is_not_turn_one(self):
        draft=project_split.analyze(io.BytesIO(b""),"使用了真实的 Sample Runner 测试服务，尚未验证异常恢复。")
        self.card["draft"]=draft["items"][0]
        step=story.build(self.root,self.data)[self.key][0]
        self.assertEqual(step["indexes"],[0])
        with patch.object(project_split,"read",side_effect=lambda tid,excerpt:excerpt([
                ("preview",0,None,"Opening"), ("user",1,1,"Not the opening")])):
            self.assertEqual(story.source(self.data,step,dict(index=0))["quotes"][0]["text"],"Opening")

    def test_topic_edit_survives_unpinning_one_of_its_sources(self):
        key="custom:two-windows"
        self.data["topics"]=[dict(key=key,parts=[dict(id="part",thread=self.thread,indexes=[3])])]
        step=story.build(self.root,self.data)[key][0]
        story.revise(self.root,step,dict(phase="复核",text="保留主题反馈"))
        workspace.change(self.root,"unpin","pin:"+self.thread)
        self.assertEqual(story.build(self.root,self.data)[key][0]["text"],"保留主题反馈")

    def test_restore_manual_links_newer_than_snapshot(self):
        import topic_map
        old=dict(asof="earlier", timeline=[])
        fresh=dict(timeline=[dict(index=2,status="completed")])
        self.data["reports"]={self.thread:fresh}
        topic_map.change(self.root,self.data,"topic_add","new",dict(thread=self.thread,first=2,last=2,name="双窗口"))
        self.data["reports"][self.thread]=old
        with patch.object(topic_map,"source_report",return_value=fresh):
            self.assertTrue(topic_map.restore_sources(self.root,self.data))
        self.assertIs(self.data["reports"][self.thread],fresh)
        with patch.object(topic_map,"source_report") as read:
            self.assertFalse(topic_map.restore_sources(self.root,self.data))
            read.assert_not_called()

    def test_unpin_forgets_local_notes(self):
        story.revise(self.root,self.step,dict(phase="校验",text="微调"))
        workspace.change(self.root,"unpin","pin:"+self.thread)
        self.assertFalse(story._edits(self.root))

    def test_cross_chat_membership_and_validation(self):
        self.data["topics"]=[dict(key=self.key,parts=[dict(id="link",thread="another",indexes=[2,3])])]
        rows=story.build(self.root,self.data)[self.key]
        self.assertEqual([(r["thread"],r["indexes"]) for r in rows if r["origin"]=="linked"],[("another",[2,3])])
        for text in ("", "   ", "a\nb", "a"*321):
            with self.assertRaises(ValueError):
                story.revise(self.root,self.step,dict(phase="校验",text=text))
