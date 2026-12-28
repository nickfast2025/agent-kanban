const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const assets=path.join(__dirname,'..','plugins','agent-kanban','skills','agent-kanban','assets');
const scripts=['token-panel.js','metrics.js','shift-data.js'].map(f=>fs.readFileSync(path.join(assets,f),'utf8'));
const {shiftHistory,topicUsage,SHIFT_LEVELS}=require('./test-locales.cjs').localized(
 'data',scripts.join('\n')+'\nreturn {shiftHistory,topicUsage,SHIFT_LEVELS}')({live:false});
function turn(index,effort,attrs={}){
 return {index,effort,model:'Nova',status:'completed',input_tokens:60,cached_input_tokens:10,
  output_tokens:3,ended_at:'2025-01-01T01:0'+index+':00Z',...attrs};
}
const chat=rows=>shiftHistory({a:{timeline:rows}},{thread:'a'});
const topic={parts:[{thread:'a',indexes:[3,1]},{thread:'b',indexes:[1]},{thread:'a',indexes:[1]}]};
function reports(middle){
 return {a:{title:'First',activities:{3:'Research'},timeline:[turn(1,'medium'),turn(2,'xhigh'),turn(3,'low')]},
  b:{title:'Second',timeline:[turn(1,'medium',{ended_at:'2025-01-01T01:02:00Z',...middle})]}};
}

test('a return to an earlier setting starts a new stage; a model-only change counts too',()=>{
 const h=chat([turn(4,'high',{model:'Breeze'}),turn(1,'low'),turn(2,'low'),turn(3,'high'),turn(5,'low')]);
 assert.deepEqual(h.stages.map(s=>[s.model,s.effort,s.count,s.total]),[
  ['Nova','low',2,126],['Nova','high',1,63],['Breeze','high',1,63],['Nova','low',1,63]]);
 assert.equal(h.switches,3);
 assert.deepEqual(h.points.map(p=>p.stage),[0,0,1,2,3]);
 assert.equal(h.stages[0].last.index,2);
 assert.equal(h.stages[2].first.index,4);
 assert.equal(h.stages[0].changed,false);
 assert.deepEqual([h.inputs,h.cached,h.output,h.total,h.fresh],[250,50,15,315,265]);
});

test('topic interleaves sources by completion time, skips unrelated turns, and counts overlaps once',()=>{
 const data=reports(),before=JSON.stringify(data),h=shiftHistory(data,{topic});
 assert.equal(JSON.stringify(data),before);
 assert.deepEqual(h.points.map(p=>[p.thread,p.index]),[['a',1],['b',1],['a',3]]);
 assert.equal(h.points[2].task,'Research');
 assert.equal(h.points[1].title,'Second');
 assert.deepEqual(h.stages.map(s=>s.total),[126,63]);
 assert.equal(h.switches,1);
 assert.equal(h.unordered,false);
 const u=topicUsage(topic,data);
 for(const k of ['count','missing','total','fresh','inputs','output','cached'])assert.equal(h[k],u[k]);
});

test('gaps and unobserved configurations do not create apparent switches',()=>{
 const h=chat([turn(1,'high'),turn(2,'mixed'),turn(3,'low'),turn(4,'medium',{status:'aborted'}),
  turn(5,'ultra'),turn(6,'high',{model:'mixed'}),turn(7,'low'),turn(9,'high')]);
 assert.equal(h.switches,0);
 assert.deepEqual(h.points.map(p=>p.known),[true,false,true,false,true,false,true,true]);
 assert.equal(h.count,7);
 assert.equal(h.missing,1);
 assert.equal(h.stages[3].total,null);
 assert.ok(h.points.every(p=>p.breakBefore));
});

test('a gap in token counters preserves known configuration and distinguishes exact zero',()=>{
 const h=chat([turn(1,'none',{cached_input_tokens:61}),turn(2,'minimal',{output_tokens:null}),
  turn(3,'minimal',{input_tokens:0,output_tokens:0,cached_input_tokens:0})]);
 assert.deepEqual(SHIFT_LEVELS,['none','minimal','low','medium','high','xhigh','ultra']);
 assert.deepEqual([h.count,h.total,h.missing,h.switches],[1,0,2,1]);
 assert.deepEqual(h.stages.map(s=>[s.total,s.missing]),[[null,1],[0,1]]);
});

test('unknown order across chats does not invent a switch between them',()=>{
 for(const ended_at of [null,'invalid']){
  const h=shiftHistory(reports({ended_at,effort:'ultra'}),{topic});
  assert.equal(h.unordered,true);
  assert.equal(h.switches,1); // only a1 → a3
  assert.equal(h.points[2].breakBefore,true);
 }
 const h=shiftHistory(reports({ended_at:'2025-01-01T01:01:00Z',effort:'ultra'}),{topic});
 assert.equal(h.unordered,true);
 assert.equal(h.switches,0);
 assert.equal(h.count,3);
});

test('missing reports, duplicate indexes and empty histories never manufacture usage',()=>{
 const data=reports();
 delete data.b;
 data.a.timeline.push(turn(1,'ultra'));
 const h=shiftHistory(data,{topic});
 assert.deepEqual([h.count,h.missing,h.total,h.switches],[1,2,63,0]);
 assert.equal(h.total,topicUsage(topic,data).total);
 assert.equal(shiftHistory({},{thread:'missing'}).total,null);
 assert.deepEqual(shiftHistory({},{topic:{parts:[]}}).stages,[]);
});

test('unfinished turns do not scramble other chats or bridge an interruption',()=>{
 const data=reports({effort:'high'});
 data.a.timeline[1]=turn(2,'low',{status:'aborted',ended_at:null});
 data.b.timeline.push(turn(2,'high',{status:'open',ended_at:null}));
 const h=shiftHistory(data,{all:true,topic:{parts:[{thread:'a',indexes:[1,2,3]},{thread:'b',indexes:[1,2]}]}});
 assert.deepEqual(h.points.map(p=>p.thread+p.index),['a1','b1','a3','a2','b2']);
 assert.equal(h.switches,1);
 assert.equal(h.points[2].breakBefore,true);
 assert.equal(h.missing,2);
 assert.equal(h.total,189);
});
