from pathlib import Path
from datetime import timezone
import sys,json,tempfile,unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"plugins/agent-kanban/skills/agent-kanban/scripts"))
import local_usage as m

class Windows(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path=Path(folder.name)/'example.jsonl'
        self.stats=m.bucket()

    def write(self,rows):
        self.path.write_bytes(b''.join(json.dumps(r).encode()+b'\n' for r in rows))

    def event(self,t,n):
        return dict(timestamp=m.datetime.fromtimestamp(t,timezone.utc).isoformat(),type="event_msg",payload=dict(
            type="token_count",info=dict(total_token_usage=dict(input_tokens=n,cached_input_tokens=n//2,output_tokens=n))))

    def test_before_boundary_and_duplicates(self):
        self.write([self.event(t,n) for t,n in [(100,20),(200,30),(201,30),(301,80)]])
        self.assertEqual(list(m.codex(self.path,200,300,0,[999999],self.stats)),[(5,5,10)])

    def test_missing_baseline(self):
        self.write([self.event(200,20)])
        self.assertEqual(list(m.codex(self.path,150,300,0,[999999],self.stats)),[])
        self.assertTrue(self.stats['partial'])

    def test_claude_request_dedup(self):
        msg=dict(timestamp=m.datetime.fromtimestamp(200,timezone.utc).isoformat(),type="assistant",requestId="r",
                 message=dict(content="not returned",usage=dict(input_tokens=12,output_tokens=3,
                 cache_read_input_tokens=23,cache_creation_input_tokens=6)))
        self.write([msg,msg])
        self.assertEqual(list(m.claude(self.path,150,300,set(),[999999],self.stats)),[(18,23,3)])

    def test_cumulative_scope_deduplicates_and_separates_index_only(self):
        import os,sqlite3,uuid
        from unittest.mock import patch
        home=self.path.parent.resolve()
        ids=[str(uuid.UUID(int=i)) for i in range(5)]
        (home/'sessions').mkdir()
        self.path=home/'sessions'/('rollout-'+ids[0]+'.jsonl')
        self.write([self.event(11,18),self.event(12,20),self.event(13,20)])
        db=sqlite3.connect(home/'state_5.sqlite')
        db.execute("CREATE TABLE threads(id TEXT,rollout_path TEXT,tokens_used INTEGER)")
        db.executemany("INSERT INTO threads VALUES(?,?,?)",[
            (ids[0],str(self.path),39),(ids[1],str(self.path),40),
            (ids[2],None,0),(ids[3],None,1000000)])
        db.commit()
        db.close()
        with patch.dict(os.environ,{"CODEX_HOME":str(home)}):
            r=m.recent_totals([ids[0],ids[0],ids[1],ids[2],ids[4]])
        self.assertEqual((r["indexed"],r["sessions"],r["scope"]),(2,1,4))
        self.assertEqual((r["fresh"],r["output"],r["cached"],r["inclusive"]),(10,20,10,80))
        self.assertEqual(r["indexOnly"],{ids[1]:40})
        self.assertEqual(r["missing"],[1,2,3])

    def test_no_data(self):
        report=m.report('30',home=self.path.parent,profile=self.path.parent)
        self.assertEqual(report["ds"]["sessions"],0)
        self.assertTrue(report["main"]["partial"])
