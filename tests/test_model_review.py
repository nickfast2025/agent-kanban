"""Synthetic turn-level checkups. No desktop sessions or provider calls."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"plugins/agent-kanban/skills/agent-kanban/scripts"))
import model_review as review
import project_split
import token_hub
import topic_map


def sample(**attrs):
    return dict(dict(index=1,model="test",effort="ultra",status="completed",requests=13,
                     input_tokens=25000,cached_input_tokens=23000,output_tokens=1000,
                     total_tokens=26000,ended_at="2024-03-21T08:00:00Z"),**attrs)


from synthetic_projects import use_synthetic_projects as setUpModule


class ModelReview(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()/"local"
        self.rep=dict(timeline=[sample()],activities={"1":"GPU 租赁咨询"})
        self.data=dict(reports={"thread":self.rep},warnings=[])

    def reload(self):
        review.populate(self.root,self.data)
        return self.data["checkup"]["thread"]

    def test_shift_reason_requires_the_same_completed_turn_and_valid_code(self):
        self.reload()
        t = self.rep["timeline"][0]
        fields = {k:t[k] for k in ("index", "model", "effort", "ended_at")}
        fields["reason"] = "other"
        for change in (dict(index=True), dict(index=2), dict(ended_at=""), dict(effort="low"),
                       dict(model="changed"), dict(reason="arbitrary text"), dict(reason=[])):
            with self.assertRaises(ValueError):
                review.record_shift(self.root, self.data, "thread", dict(fields, **change))
        for rows in ([t, t], [dict(t, status="aborted")], [dict(t, status="open")]):
            self.rep["timeline"] = rows
            with self.assertRaises(ValueError):
                review.record_shift(self.root, self.data, "thread", fields)
        self.assertFalse(self.root.exists())
        self.rep["timeline"] = [t]
        review.record_shift(self.root, self.data, "thread", fields)
        self.reload()
        self.assertEqual(self.data["shiftReasons"], [dict(fields, thread="thread")])
        self.rep["timeline"] = [dict(t, model="changed")]
        self.reload()
        self.assertEqual(self.data["shiftReasons"], [])

    def week(self,reported="demo-pro"):
        self.data.update(generated="2024-03-22T20:00:00Z",board=[])
        self.rep.update(timeline=[sample(index=i,model="demo-pro",requests=1,usage_models={reported:1},
                        ended_at=f"2024-03-2{i%2}T08:00:00Z") for i in range(1,4)],
                        activities={str(i):"GPU 租赁咨询" for i in range(1,4)})
        self.reload()
        return self.data["effortWeek"][0]

    def test_week_and_route_trial(self):
        g=self.week()
        self.assertEqual((g["covered"],g["different"],g["findings"][0]["status"]),(3,0,"down"))
        g=self.week("demo-lite")
        self.assertEqual((g["different"],g["trials"],g["findings"]),(3,[],[]))
        for check in self.data["checkup"]["thread"]:
            check["outcome"]="first"
        self.assertEqual(review.weekly(self.root,self.data)[0]["trials"][0]["n"],3)
        self.rep["timeline"][0]["requests"]=2
        self.assertFalse(review.weekly(self.root,self.data)[0]["trials"])
        self.data["generated"]="2024-03-31T12:00:00Z"
        self.assertEqual(review.weekly(self.root,self.data),[])

    def test_single_explicit_project_hints_only_suggest_never_merge(self):
        hints=project_split.topic_hints([("user",1,None,"MapleDemo 继续"),("final",1,None,"下一步"),
            ("user",2,None,"对比 SampleRepo 和 MapleDemo"),("final",3,None,"MapleDemo")])
        self.assertEqual(hints,{"1":"MapleDemo"})
        self.week()
        self.data["reports"]["other"]=dict(self.rep,topicHints=hints)
        self.data["board"]=[dict(key="a",task="MapleDemo",kind="project",thread="thread",draft=dict(index=2))]
        topic_map.populate(self.root,self.data)
        topic=self.data["topics"][0]
        self.assertEqual(topic["count"],1)
        self.assertEqual(topic["suggestions"],[dict(thread="other",indexes=[1])])

    def test_topic_links_are_local_scoped_and_reversible(self):
        g=self.week()
        self.data["reports"]["other"]=dict(self.rep)
        self.reload()
        self.data["board"]=[dict(key="a",task="GPU",kind="project",thread="thread",draft=dict(index=2),turns=[1,3])]
        def update():
            topic_map.populate(self.root,self.data)
            return self.data["topics"][0]
        self.assertEqual(update()["count"],1)
        def add(thread,a,b):
            return topic_map.change(self.root,self.data,"topic_add","a",dict(thread=thread,first=a,last=b))
        for args in [("thread",2,2),("thread",0,3),("other",1,4),("absent",1,1)]:
            with self.assertRaises(ValueError):
                add(*args)
        add("other",1,3)
        t=update()
        self.assertEqual((t["count"],t["week"][0]["turns"]),(4,4))
        k=t["feedback"]["key"]
        for config in (t["week"][0]["key"],g["key"]):
            with self.assertRaises(ValueError):
                review.record_effort(self.root,self.data,config,"high")
        self.assertNotEqual(k,g["key"])
        review.record_effort(self.root,self.data,k,"high")
        self.assertEqual(update()["feedback"]["vote"],"high")
        self.assertIsNone(self.data["effortWeek"][0]["vote"])
        review.record_effort(self.root,self.data,k,"clear")
        self.assertIsNone(update()["feedback"]["vote"])
        topic_map.change(self.root,self.data,"topic_remove",t["parts"][-1]["id"],None)
        self.assertEqual(update()["count"],1)
        self.assertEqual(len(self.data["reports"]["other"]["timeline"]),3)

    def test_feedback_follows_its_exact_topic_model_and_effort(self):
        self.week()
        self.data["board"]=[dict(key="a",task="GPU",kind="project",thread="thread",draft=dict(index=2))]
        def feedback():
            topic_map.populate(self.root,self.data)
            return self.data["topics"][0].get("feedback")
        original=feedback()
        review.record_effort(self.root,self.data,original["key"],"high")
        self.assertEqual(feedback()["vote"],"high")
        row=self.rep["timeline"][1]
        row["effort"]="low"
        self.assertIsNone(feedback()["vote"])
        self.assertNotEqual(feedback()["key"],original["key"])
        row["effort"]="ultra"
        self.assertEqual(feedback()["vote"],"high")
        row["usage_models"]={"other":1}
        self.assertIsNone(feedback())

    def test_whole_chat_feedback_does_not_vote_on_a_child_topic(self):
        self.week()
        self.data["board"]=[dict(key="a",task="GPU",kind="project",thread="thread",draft=dict(index=2)),
                            dict(key="pin:thread",task="Chat",kind="pin",thread="thread")]
        topic_map.populate(self.root,self.data)
        f=self.data["chatFeedback"]["pin:thread"]
        review.record_effort(self.root,self.data,f["key"],"high")
        topic_map.populate(self.root,self.data)
        self.assertEqual(self.data["chatFeedback"]["pin:thread"]["vote"],"high")
        self.assertIsNone(self.data["topics"][0]["feedback"]["vote"])
        self.rep["activities"]["3"]="其他工作"
        topic_map.populate(self.root,self.data)
        self.assertIsNone(self.data["chatFeedback"]["pin:thread"]["vote"])

    def test_cheap_inquiry_and_complex_experiment_have_distinct_rules(self):
        for label in ["GPU 租赁咨询","GPU 选型与预算","实验结果解读","PR 状态查询"]:
            score=review.review(sample(),label,[])
            self.assertEqual((score["status"],score["target"]),("down","medium"))
        score=review.review(sample(effort="xhigh",requests=100),"算子性能实验",["validation"])
        self.assertEqual((score["status"],score["target"]),("keep","xhigh"))
        self.assertEqual(review.review(sample(effort="low"),"算子性能实验",[])["status"],"unknown")

    def test_tokens_requests_and_effort_are_not_verdicts(self):
        for effort in ["low","ultra","other",None]:
            self.assertEqual(review.review(sample(requests=980,effort=effort),None,[])["status"],"unknown")
        for flag in ("blocked","incomplete","risk","validation"):
            self.assertEqual(review.review(sample(),"GPU 选型与预算",[flag])["status"],"unknown")
        for invalid in [dict(model="mixed"),dict(status="open"),dict(effort=None),dict(total_tokens=None),
                        dict(cached_input_tokens=99999)]:
            self.assertEqual(review.review(sample(**invalid),"GPU 租赁咨询",[])["status"],"unknown")

    def test_raising_effort_requires_feedback_and_reason(self):
        for vote in ("rework","unresolved"):
            for cause in [None,"environment","context","changed"]:
                self.assertEqual(review.review(sample(effort="low"),"代码开发",[],vote,cause)["status"],"unknown")
            result=review.review(sample(effort="medium"),"代码开发",[],vote,"reasoning")
            self.assertEqual((result["status"],result["target"]),("up","high"))
        self.assertEqual(review.review(sample(),"代码开发",[],"unresolved","reasoning")["status"],"unknown")

    def test_duplicate_and_unfinished_excluded(self):
        self.rep["timeline"]+=[sample(index=1),sample(index=2,status="open"),sample(index=3,status="aborted"),sample(index=4)]
        self.assertEqual([x["index"] for x in self.reload()],[4])
        self.assertFalse(self.root.exists())

    def test_separate_feedback_persists_can_undo_and_is_tied_to_measurements(self):
        row=self.reload()[0]
        key=row["sample"]
        self.assertFalse(self.root.exists())
        for fields in [None,{},dict(outcome="fail"),dict(outcome="first",cause="reasoning"),dict(outcome="rework",cause="other")]:
            with self.assertRaises(ValueError):
                review.record(self.root,self.data,key,fields)
        with self.assertRaises(ValueError):
            review.record(self.root,self.data,"foreign",dict(outcome="rework"))
        review.record(self.root,self.data,key,dict(outcome="unresolved",cause="context"))
        self.assertEqual(self.reload()[0]["status"],"unknown")
        self.assertFalse(token_hub.preferences(self.root)[0])
        self.rep["timeline"]=[sample(output_tokens=2000)]
        self.assertIsNone(self.reload()[0]["outcome"])
        self.rep["timeline"]=[sample()]
        self.assertEqual(self.reload()[0]["cause"],"context")
        review.record(self.root,self.data,key,dict(outcome="clear"))
        self.assertEqual(self.reload()[0]["status"],"down")

    def test_explain_prior_results_does_not_claim_new_experiment(self):
        lines=[("user",1,None,"已经验证了什么，租卡是为了再验证什么？"),
               ("final",1,None,"SIMD 算子基准结果如下"),
               ("user",2,None,"这个卡可以吗"),("final",2,None,"这张显卡的 CUDA 不兼容"),
               ("user",3,None,"请帮我付款租 GPU"),("final",3,None,"没有权限，无法执行")]
        self.assertEqual(project_split.activities(lines)["1"],"实验结果解读")
        self.assertEqual(project_split.activities(lines)["2"],"GPU 兼容性核对")
        self.assertEqual(project_split.assessment_hints(lines)["3"],["blocked","risk"])
