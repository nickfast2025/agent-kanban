// Offline implementation of the board actions. Only the current page owns these values.
const demoNotes=new Map(), demoVotes=new Map();
let demoSerial=0;
function notice(message=''){ui('state').textContent=message}
function showSample(id){
 const report=data.reports[id];
 if(!report)return;
 storyDialog(report.title,meta('模拟对话 · '+report.turns+' 轮')+
   '<div class="story-excerpt">'+Object.entries(report.examples).map(([n,t])=>
    '<article><b>第 '+n+' 轮 · '+esc(t.topic)+'</b><div>'+esc(t.user)+'</div></article>'+
    '<article><b>示例答复</b><div>'+esc(t.final)+'</div></article>').join('')+'</div>');
}
function sampleSettings(){
 return bar('演示说明',back())+info('示例内容',data.recent.length+' 个虚构窗口，所有数据都在此页面内。')+
  info('本地记录','不读取本机对话，不连接模型或其他服务。')+
  info('操作范围','可以试用拆分主题、话题微调、换挡反馈与用量复盘。关闭或重载页面即还原。')+
  info('模型名称','Nova、Breeze 是虚构模型，档位仅用于演示。')+
  '<div class="ah-cta">'+btn('sample-reset','还原示例')+btn('manager','查看模型复盘')+'</div>';
}
function refreshSample(){
 data.chatFeedback={};
 data.stories={};
 data.pins=data.board.map(c=>c.thread);
 function attach(item,parts,chat){
  const rows=[],configs=new Map();
  for(const p of parts){
   const report=data.reports[p.thread];
   for(const i of p.indexes){
    const t=report.examples[i],r=report.timeline[i-1];
    const id=item.key+'-'+p.thread+'-'+i;
    const sample=data.checkup[p.thread][i-1];
    if(!chat||i===report.turns)configs.set(r.model+'/'+r.effort,r);
    rows.push({id,indexes:[i],thread:p.thread,phase:t.phase,text:t.text,stamp:t.stamp,
     ...demoNotes.get(id),edited:demoNotes.has(id),caution:['rework','unresolved'].includes(sample.outcome)});
   }
  }
  data.stories[item.key]=rows.sort((a,b)=>a.stamp.localeCompare(b.stamp));
  item.count=rows.length;
  delete item.feedback;
  if(configs.size===1){
   const {model,effort,index}=configs.values().next().value;
   const key=item.key+'/'+model+'/'+effort;
   const binding={model,effort,key,vote:demoVotes.get(key),caution:rows.some(r=>r.caution)};
   if(chat)data.chatFeedback[item.key]={...binding,index};
   else item.feedback=binding;
  }
 }
 for(const c of data.board){
  attach(c,[{thread:c.thread,indexes:data.reports[c.thread].timeline.map(t=>t.index)}],true);
 }
 for(const g of data.topics)attach(g,g.parts,false);
}
refreshSample();
function totalsSample(){
 const byChat={};
 let fresh=0,cached=0,output=0;
 for(const [id,r] of Object.entries(data.reports)){
  const volume=chatUsage(r);
  byChat[id]=volume.total;
  fresh+=volume.inputs;cached+=volume.cached;output+=volume.output;
 }
 const scope=Object.keys(byChat).length;
 return {scope,indexed:scope,sessions:scope,byChat,missing:[],indexOnly:{},inclusive:fresh+cached+output,fresh,cached,output};
}
function sampleMonitor(key){
 const end=Date.parse(data.generated)/1000;
 const start=end-({'30':1800,'60':3600,day:9*3600,week:6*86400+9*3600})[key];
 const main={fresh:0,cached:0,output:0,sessions:0};
 for(const rep of Object.values(data.reports)){
  const turns=rep.timeline.filter(t=>Date.parse(t.ended_at)/1000>=start);
  if(turns.length)main.sessions++;
  for(const t of turns){
   main.fresh+=t.input_tokens-t.cached_input_tokens;
   main.output+=t.output_tokens;
   main.cached+=t.cached_input_tokens;
  }
 }
 const sub={sessions:0,fresh:0,output:0,cached:0};
 // One independent simulated tool run, 45 minutes before the example clock.
 const ds={sessions:end-start>=2700?1:0,fresh:680,output:220,cached:320};
 return {main,sub,ds,start,end};
}
async function request(action,key,fields){
 if(action==='recent_usage')return totalsSample();
 if(action==='local_usage')return sampleMonitor(key);
 if(action==='story_source'||action==='story_edit'){
  const step=data.stories[key]?.find(x=>x.id===fields.id);
  if(!step)throw Error('找不到这段示例。');
  if(action==='story_source'){
   const t=data.reports[step.thread].examples[fields.index];
   return {quotes:[{role:'user',text:t.user},{role:'final',text:t.final}]};
  }
  if(fields.reset)demoNotes.delete(step.id);
  else{
   if(!fields.phase||!fields.text)throw Error('请填写阶段和摘要。');
   demoNotes.set(step.id,{phase:fields.phase,text:fields.text});
  }
  refreshSample();return {stories:data.stories,revision:'example'};
 }
 throw Error('本次操作需要本机版。');
}
function samplePart(dest,fields){
 const {thread,first,last,name}=fields;
 const report=data.reports[thread];
 if(!report||!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last>report.turns)
   throw Error('请选择示例中的完整轮次。');
 let g=data.topics.find(t=>t.key===dest);
 if(dest==='new'){
  if(!name||name.length>24)throw Error('请输入 1 到 24 个字的主题名。');
  if(data.topics.some(t=>t.name===name))throw Error('已有同名主题，请选「并入已有主题」。');
  g={key:'custom:new-'+(++demoSerial),name,parts:[]};
  data.topics.unshift(g);
 }
 if(!g)throw Error('请先选择要关联的主题。');
 if(g.parts.some(p=>p.thread===thread&&p.indexes.some(i=>i>=first&&i<=last)))
   throw Error('这个主题已包含所选轮次，请另选片段。');
 g.parts.push({id:'new-'+(++demoSerial),thread,indexes:report.timeline.slice(first-1,last).map(t=>t.index)});
 topicUI.open=g.key;
}
async function write(action,key,fields){
 const at=data.board.findIndex(c=>c.key===key);
 try{
  switch(action){
   case 'topic_preview':topicUI.preview={thread:key,preview:data.reports[key]};return true;
   case 'topic_add':samplePart(key,fields);break;
   case 'effort_vote':
    if(fields==='clear')demoVotes.delete(key);else demoVotes.set(key,fields);
    break;
   case 'checkup_vote':{
    const t=Object.values(data.checkup).flat().find(v=>v.sample===key);
    const outcome=fields.outcome==='clear'?null:fields.outcome;
    const cause=['unresolved','rework'].includes(outcome)?fields.cause:null;
    Object.assign(t,{outcome,cause},t.choices[(outcome||'None')+'/'+(cause||'None')]);
    break;
   }
   case 'pin':data.board.unshift({...data.recent.find(r=>r.id===key).exampleCard});break;
   case 'unpin':if(at>=0)data.board.splice(at,1);break;
   case 'edit':Object.assign(data.board[at],fields,{edited:true});break;
   case 'reset':data.board[at]={...data.recent.find(r=>r.id===data.board[at].thread).exampleCard};break;
   case 'analyze':break;
   default:throw Error('离线演示不连接本机工具。');
  }
  refreshSample();return true;
 }catch(e){notice(e.message);return false}
}
