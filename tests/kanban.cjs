const localized = require('./test-locales.cjs').localized;
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const asset=name=>fs.readFileSync(path.join(__dirname,'..','plugins/agent-kanban/skills/agent-kanban/assets',name),'utf8');
const source=asset('token-panel.js');
const {topicUsage,chatUsage}=localized('data',source+'\n'+asset('metrics.js')+'\nreturn {topicUsage,chatUsage}')({live:false});
const sample=(index,attrs={})=>({index,status:'completed',input_tokens:61,cached_input_tokens:41,output_tokens:5,model:'example',effort:'high',...attrs});
test('one conversation is counted once inside a topic, other windows retain their own turn indexes',()=>{
 const rows={one:{timeline:[sample(1),sample(2)]},two:{timeline:[sample(1)]}};
 const use=topicUsage({parts:[{thread:'one',indexes:[1]},{thread:'one',indexes:[1,2]},{thread:'two',indexes:[1]}]},rows);
 assert.deepEqual([use.count,use.total,use.fresh,use.sources],[3,198,75,2]);
 assert.deepEqual([use.inputs,use.cached,use.output],[60,123,15]);
 assert.equal(use.models[0].count,3);
});
test('interrupted, ambiguous and absent turns do not become zero or borrow the whole conversation',()=>{
 const r={one:{timeline:[sample(1),sample(1),sample(2,{status:'aborted'}),sample(3,{cached_input_tokens:80})]}};
 const use=topicUsage({parts:[{thread:'one',indexes:[1,2,3,4]}]},r);
 assert.equal(use.total,null);
 assert.equal(use.missing,4);
 assert.equal(chatUsage({usage:{input_tokens:30,cached_input_tokens:31,output_tokens:20}}),null);
 assert.equal(chatUsage({usage:sample(1)}).total,66);
});
test('incomplete topics identify partial reads and group each actual configuration',()=>{
 const r={one:{timeline:[sample(1),sample(2,{model:'another'}),sample(3,{status:'open'})]}};
 const use=topicUsage({parts:[{thread:'one',indexes:[1,2,3]}]},r);
 assert.equal(use.models.length,2);
 assert.equal(use.missing,1);
 assert.equal(use.total,132);
});
const storySource=fs.readFileSync(path.join(__dirname,'..','plugins','agent-kanban','skills',
 'agent-kanban','assets','story.js'),'utf8').split('/*LOCAL_ONLY*/')[0];
function advice(card, data={}){
 return localized('data','modelTitle',storySource+'\nreturn storyAdvice;')(data,String)(card);
}
test('topic advice shows upgrade, downgrade and same level with explicit directions',()=>{
 const row={index:4,status:'completed',model:'demo',effort:'high'};
 const data={reports:{a:{timeline:[row]}},checkup:{a:[{index:4,status:'up',target:'xhigh'}]}};
 const card={kind:'project',thread:'a',draft:{index:4}};
 const up=advice(card,data);
 assert.equal(up.direction,'↑ 升档');
 assert.match(up.title,/high → xhigh/);
 data.checkup.a[0].status='keep';
 assert.equal(advice(card,data).direction,'→ 平档');
 assert.match(advice(card,data).title,/保持 high/);
 row.effort='ultra';
 const down=advice({kind:'topic',thread:'a',turns:[4],next:'查看用量'},data);
 assert.equal(down.direction,'↓ 降档');
 assert.match(down.title,/ultra → medium/);
});
test('topic advice does not infer a direction from another topic or a mismatched model',()=>{
 const row={index:4,status:'completed',model:'demo',effort:'high'};
 const data={reports:{a:{timeline:[row]}}};
 const card={kind:'project',thread:'a',draft:{index:0},next:'验证真实模型'};
 assert.equal(advice(card,data).direction,'起步建议');
 assert.equal(advice({...card,draft:{hold:true}},data).direction,'→ 平档');
 assert.equal(advice({kind:'topic',thread:'a',turns:[3,4],next:'查看用量'},data).direction,'暂不判档');
 row.usage_models={other:2};
 assert.equal(advice({kind:'topic',thread:'a',turns:[4],next:'查看用量'},data).direction,'暂不判档');
});
test('weekly downshift continues to require comparison evidence',()=>{
 const f={label:'查询',peer:2,n:4,status:'down',target:'medium'};
 const data={topics:[{key:'t',week:[{model:'demo',effort:'xhigh',findings:[f]}]}]};
 assert.equal(advice({key:'t'},data).state,'wait');
 f.peer=3;
 assert.equal(advice({key:'t'},data).direction,'↓ 降档');
});

test('feedback adjusts one level within a topic, respects risk and can be cleared',()=>{
 const g={key:'t',week:[],feedback:{vote:'high',model:'demo',effort:'high'}};
 const read=(key='t')=>advice({key},{topics:[g]});
 assert.equal(read().title,'high → medium');
 assert.match(read().why,/因为您上次选择了「再省一点」/);
 assert.ok(!read('other').opinion);
 g.feedback.caution=true;
 assert.equal(read().state,'hold');
 g.feedback.caution=false;
 g.feedback.vote='low';
 assert.equal(read().title,'high → xhigh');
 g.feedback.effort='ultra';
 assert.match(read().title,/最高档/);
 g.feedback.vote='ok';
 assert.equal(read().title,'保持 ultra');
 g.feedback.vote=null;
 assert.ok(!read().opinion);
});
test('monitor only includes a second tool for periods that have actual readings',()=>{
 const show=localized('data','inline','bar','ico','meta','when','num','row',
  source+'\nwatching=true;watchData=row;return monitorBody();');
 const main={fresh:11,cached:4,output:7,sessions:1},sub={fresh:1,cached:0,output:2,sessions:1};
 const view=ds=>show({},true,(a,b)=>a+b,String,String,String,String,{main,sub,ds,start:1,end:2});
 for(const missing of [undefined,{sessions:0},{sessions:0,partial:true}]){
  const html=view(missing);
  assert.match(html,/Codex 合计 21 Token/);
  assert.doesNotMatch(html,/Claude|DeepSeek|Chat.cmd/);
  assert.equal((html.match(/<td>/g)||[]).length,10);
 }
 const extra=view({...main,output:0});
 assert.match(extra,/Claude Code 合计 11 Token/);
 assert.equal((extra.match(/<td>/g)||[]).length,15);
 assert.doesNotMatch(view({sessions:0}),/Claude/);
});
