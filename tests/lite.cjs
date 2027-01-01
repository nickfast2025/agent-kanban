const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const assets=path.join(__dirname,'..','plugins','agent-kanban','skills','agent-kanban','assets');
const scripts=['token-panel.js','metrics.js','shift-data.js','discovery.js'].map(f=>fs.readFileSync(path.join(assets,f),'utf8'));
const {shiftHistory,shiftResults,discovery}=require('./test-locales.cjs').localized(
 'data',scripts.join('\n')+'\nreturn {shiftHistory,shiftResults,discovery}')({live:false});

function sample(titles){
 return {recent:titles.map((title,i)=>({title,id:'c'+i})),reports:{},topics:[]};
}
function hints(data,id,name){
 data.reports[id]={timeline:[{index:1,status:'completed'},{index:2,status:'aborted'}],topicHints:{1:name,2:name}};
}
const part=(thread,n=1)=>({thread,indexes:[n]});
test('cold start suggests one cross-chat topic using titles only, in either language',()=>{
 for(const [titles,name] of [[['成都机票','成都酒店','成都景点','报销发票'],'成都旅行'],
  [['Orchid release','Update ORCHID','Orchid review','Code review'],'Orchid']]){
  const data=sample(titles),before=JSON.stringify(data);
  const groups=discovery.find(data);
  assert.equal(groups.length,1);
  const [g]=groups;
  assert.equal(g.name,name);
  assert.equal(g.target,'new');
  assert.deepEqual([...g.windows.keys()],['c0','c1','c2']);
  assert.equal(g.pending,0);
  assert.equal(JSON.stringify(data),before);
  assert.deepEqual(discovery.find(data,new Set([g.key])),[]);
 }
});
test('only explicit, completed matches are candidates, prefer a topic containing matching turns',()=>{
 const d=sample(['A','B','C','D']);
 hints(d,'c0','Garden');hints(d,'c1','garden');hints(d,'c2','GARDEN');hints(d,'c3','Other');
 d.topics=[{key:'x',name:'Spring',parts:[part('c1',3)]},{key:'y',name:'Seeds',parts:[part('c0')]}];
 const [g]=discovery.find(d);
 assert.equal(g.target,'y');
 assert.equal(g.pending,2);
 assert.deepEqual([...g.windows.get('c0')],[1]);
 assert.equal(g.windows.has('c3'),false);
 d.topics[1].parts.push(part('c1'),part('c2'));
 assert.deepEqual(discovery.find(d),[]);
});
test('a matching topic can bring a second chat into scope, unrelated window overlap cannot',()=>{
 const d=sample(['A','B']);
 hints(d,'c0','Garden');
 d.topics=[{key:'x',name:'Garden',parts:[part('c1')]}];
 assert.equal(discovery.find(d)[0].target,'x');
 d.topics[0].name='Unrelated';
 assert.deepEqual(discovery.find(d),[]);
 d.recent[1].title='Garden planning';
 assert.equal(discovery.find(d)[0].target,'new');
});
test('filters common labels, secrets and single-window mentions',()=>{
 const d=sample(['GitHub review','GitHub review','未命名对话','未命名对话','sk-abcdef','sk-abcdef','Orchid update']);
 assert.deepEqual(discovery.find(d),[]);
 assert.equal(discovery.mentions('C++ release','C++'),true);
 assert.equal(discovery.mentions('carpet','car'),false);
});
function history(rows){
 const timeline=rows.map((item,i)=>({index:i+1,status:'completed',model:'Nova',input_tokens:5,cached_input_tokens:3,output_tokens:2,
  ...(typeof item==='string'?{effort:item}:item)}));
 return shiftHistory({x:{timeline}},{thread:'x'});
}
test('one increase after a drop, separate first-pass ratings from completion and later increases',()=>{
 const h=history(['high','low','low','medium','high','medium']);
 assert.deepEqual(shiftResults(h,{x:[{index:1,outcome:'first'},{index:2,outcome:'first'},{index:6,outcome:'rework'}]}),
  {completed:6,down:2,back:1,assessed:2,first:1});
 assert.equal(h.total,42);
});
test('gaps, missing effort, simultaneous turns and model changes do not count as returning',()=>{
 for(const middle of [{model:'Other',effort:'high'},{status:'aborted'},{}]){
  const stats=shiftResults(history(['high','medium',middle,'high']));
  assert.equal(stats.back,0);
  assert.equal(stats.first,0);
  assert.equal(stats.completed,middle.status==='aborted'?3:4);
 }
 const a={index:1,model:'Nova',effort:'low',ended_at:'2025-04-01T00:00:00Z',status:'completed'};
 const h=shiftHistory({a:{timeline:[a]},b:{timeline:[{...a,effort:'high'}]}},{topic:{parts:[part('a'),part('b'),part('a')]}});
 assert.equal(shiftResults(h).down,0);
 assert.equal(shiftResults(h).completed,2);
});
