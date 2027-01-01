// Configured effort, never the suggested next setting or an inferred service route.
const SHIFT_LEVELS=['none','minimal','low','medium','high','xhigh','ultra'];

function shiftPoint(thread,report,index,turn){
 const model=turn?.model||'', effort=turn?.effort||'';
 const known=turn?.status==='completed'&&typeof model==='string'&&!!model.trim()&&
  !/^(unknown|auto|default|mixed|none)$/i.test(model)&&SHIFT_LEVELS.includes(effort);
 const fresh=turn?freshCost(turn):null;
 const usage=fresh==null?{inputs:null,cached:null,output:null,total:null}:
  {inputs:turn.input_tokens-turn.cached_input_tokens,cached:turn.cached_input_tokens,
   output:turn.output_tokens,total:turn.input_tokens+turn.output_tokens};
 return {thread,index,turn,title:report?.title||'',task:report?.activities?.[index]||'',
  ended_at:turn?.ended_at||null,model,effort,known,fresh,...usage};
}

function shiftPoints(reports,{thread,topic}){
 // A chat can contribute several overlapping ranges, even with identical turn
 // numbers in other chats. Missing/ambiguous records must remain visible as gaps.
 const selected=new Map();
 if(topic){
  for(const part of topic.parts||[]){
   if(!selected.has(part.thread))selected.set(part.thread,new Set());
   for(const n of part.indexes)selected.get(part.thread).add(n);
  }
 }else if(thread)selected.set(thread,null);
 const points=[];
 for(const [id,subset] of selected){
  const report=reports[id], byIndex=new Map();
  for(const turn of report?.timeline||[]){
   if(!subset||subset.has(turn.index))byIndex.set(turn.index,byIndex.has(turn.index)?null:turn);
  }
  for(const index of [...(subset||byIndex.keys())].sort((a,b)=>a-b)){
   points.push(shiftPoint(id,report,index,byIndex.get(index)||null));
  }
 }
 return points;
}

function orderShiftPoints(points){
 // Local turn numbers order one chat. Only interleave chats with reliable clocks.
 if(new Set(points.map(p=>p.thread)).size<2)return false;
 const times=new Map(), ties=new Set(), owners=new Map();
 let previous;
 for(const p of points){
  const time=Date.parse(p.ended_at);
  // Open and interrupted turns have no completion time. Keep them off the
  // completed timeline without losing the ordering of all the other chats.
  if(!Number.isFinite(time)&&['aborted','open'].includes(p.turn?.status))continue;
  if(!Number.isFinite(time)||(p.thread===previous?.thread&&time<times.get(previous))){
   // Preserve per-chat order. Never connect the last turn of one chat to the
   // first turn of another just because the ranges were attached in that order.
   points.forEach((q,i)=>{q.isolatedGroup=i>0&&q.thread!==points[i-1].thread});
   return true;
  }
  if(owners.has(time)&&owners.get(time)!==p.thread)ties.add(time);
  owners.set(time,p.thread);
  times.set(p,time);
  previous=p;
 }
 let untimedThread;
 for(const p of points){
  p.untimed=!times.has(p);
  p.afterGap=p.thread===untimedThread;
  untimedThread=p.untimed?p.thread:undefined;
  p.ambiguous=ties.has(times.get(p));
 }
 points.sort((a,b)=>(times.get(a)??Infinity)-(times.get(b)??Infinity));
 return ties.size>0;
}

function shiftHistory(reports,scope){
 const points=shiftPoints(reports,scope), stages=[];
 const unordered=orderShiftPoints(points);
 const counters=()=>({count:0,missing:0,inputs:0,cached:0,output:0,total:null,fresh:null});
 const result={points,stages,switches:0,unordered,...counters()};
 let previous;
 for(const point of points){
  const {model,effort,known}=point;
  // Topic selection excludes unrelated turns deliberately. A skipped index in
  // the full chat, however, means we no longer know the adjacent configuration.
  point.breakBefore=!known||!previous?.known||!!point.isolatedGroup||!!point.afterGap||
   !!point.ambiguous||!!previous?.ambiguous||((!scope.topic||scope.all)&&point.thread===previous.thread&&point.index!==previous.index+1);
  const changed=!point.breakBefore&&(previous.model!==model||previous.effort!==effort);
  if(changed)result.switches++;
  if(point.breakBefore||changed)stages.push({first:point,points:[],model,effort,known,
   breakBefore:point.breakBefore,changed,...counters()});
  const stage=stages.at(-1);
  point.stage=stages.length-1;
  stage.points.push(point);
  stage.last=point;
  for(const row of [result,stage]){
   if(point.total==null){row.missing++;continue}
   row.count++;
   row.inputs+=point.inputs;
   row.output+=point.output;
   row.cached+=point.cached;
   row.fresh=row.inputs+row.output;
   row.total=row.fresh+row.cached;
  }
  previous=point;
 }
 return result;
}

// Count observed changes in one topic, never assume that a return was a retry.
function shiftResults(history,checks){
 const stats={completed:0,first:0,assessed:0,down:0,back:0};
 const outcomes=new Map();
 let previous,lowered=false;
 for(const p of history.points){
  if(p.turn?.status==='completed')stats.completed++;
  if(p.breakBefore||p.model!==previous?.model)lowered=false;
  else{
   const change=SHIFT_LEVELS.indexOf(p.effort)-SHIFT_LEVELS.indexOf(previous.effort);
   if(change<0){
    stats.down++;lowered=true;
    if(!outcomes.has(p.thread))outcomes.set(p.thread,new Map((checks?.[p.thread]||[]).map(c=>[c.index,c.outcome])));
    const outcome=outcomes.get(p.thread).get(p.index);
    if(outcome==='first')stats.first++;
    if(outcome)stats.assessed++;
   }
   if(change>0&&lowered){stats.back++;lowered=false}
  }
  previous=p;
 }
 return stats;
}
