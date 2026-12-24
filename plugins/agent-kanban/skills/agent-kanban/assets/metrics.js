// Count only complete, explicitly attached turns. A thread can appear on many cards.
function topicUsage(topic, reports) {
 const used=new Set(), sources=new Set(), configs=new Map();
 const result={count:0,missing:0,inputs:0,cached:0,output:0,segments:[],sources:0,models:[]};
 const indexes=new Map();
 for(const part of topic?.parts||[]){
  const id=part.thread, report=reports[id];
  if(!indexes.has(id)){
   const byIndex=new Map();
   for(const t of report?.timeline||[])byIndex.set(t.index,byIndex.has(t.index)?null:t);
   indexes.set(id,byIndex);
  }
  const segment={id,title:report?.title||tr('来源暂不可用','Source unavailable'),turns:[],total:0,missing:0};
  for(const n of part.indexes){
   const key=id+'#'+n;
   if(used.has(key))continue;
   used.add(key);
   sources.add(id);
   const t=indexes.get(id).get(n);
   segment.turns.push(n);
   if(!t||freshCost(t)==null){
    result.missing++;segment.missing++;continue;
   }
   const inputs=t.input_tokens-t.cached_input_tokens, total=t.input_tokens+t.output_tokens;
   result.inputs+=inputs;
   result.cached+=t.cached_input_tokens;
   result.output+=t.output_tokens;
   result.count++;
   segment.total+=total;
   const name=[t.model||tr('未注明模型','Unspecified model'),t.effort].filter(Boolean).join(' · ');
   const group=configs.get(name)||{name,total:0,count:0};
   group.total+=total;group.count++;
   configs.set(name,group);
  }
  if(segment.turns.length)result.segments.push(segment);
 }
 result.sources=sources.size;
 result.models=Array.from(configs.values());
 result.total=result.count?result.inputs+result.output+result.cached:null;
 result.fresh=result.count?result.inputs+result.output:null;
 return result;
}
function chatUsage(report) {
 const u=report?.usage;
 if(!u||![u.input_tokens,u.cached_input_tokens,u.output_tokens].every(x=>Number.isSafeInteger(x)&&x>=0)||
    u.input_tokens<u.cached_input_tokens)return null;
 return {total:u.input_tokens+u.output_tokens,inputs:u.input_tokens-u.cached_input_tokens,
         cached:u.cached_input_tokens,output:u.output_tokens};
}
