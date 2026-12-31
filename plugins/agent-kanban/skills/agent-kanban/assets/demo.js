// Offline implementation of the board actions. Only the current page owns these values.
const demoNotes=new Map(), demoVotes=new Map();
let demoSerial=0;
function notice(message=''){ui('state').textContent=uiText(message)}
function showSample(id){
 const report=data.reports[id];
 if(!report)return;
 storyDialog(report.title,meta(tr('模拟对话 · '+report.turns+' 轮','Example chat · '+report.turns+' turns'))+
   '<div class="story-excerpt">'+Object.entries(report.examples).map(([n,t])=>
    '<article><b>'+tr('第 '+n+' 轮','Turn '+n)+' · '+esc(t.topic)+'</b><div>'+esc(t.user)+'</div></article>'+
    '<article><b>'+tr('示例答复','Sample reply')+'</b><div>'+esc(t.final)+'</div></article>').join('')+'</div>');
}
function sampleSettings(){
 return bar(tr('演示说明','About the demo'),back())+info(tr('示例内容','Examples'),data.recent.length+tr(' 个虚构窗口，所有数据都在此页面内。',' fictional chats. All data is embedded in this page.'))+
  info(tr('本地记录','Local data'),tr('不读取本机对话，不连接模型或其他服务。','The demo never reads local chats or connects to a model or other service.'))+
  info(tr('操作范围','Try it out'),tr('可以试用拆分主题、话题微调、换挡反馈与用量复盘。关闭或重载页面即还原。','Try linking topics, editing a timeline, rating effort or reviewing usage. Reload to reset your edits.'))+
  info(tr('模型名称','Models'),tr('Nova、Breeze 是虚构模型，档位仅用于演示。','Nova and Breeze are fictional. Their effort settings are examples.'))+
  '<div class="ah-cta">'+btn('sample-reset',tr('还原示例','Reset demo'))+btn('manager',tr('查看模型复盘','Open model review'))+'</div>';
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
// Translate only fields from the original fixture. Never look up user-supplied text.
// Keep both fictional scenes in memory. A language or mode change must not lose edits.
const sampleBoards={pro:data,lite:data.travel};
delete data.travel;
const sampleOriginals=new Map();
function useSample(mode){
 data=sampleBoards[mode];
 items=data.items;
 if(!sampleOriginals.has(data))sampleOriginals.set(data,JSON.parse(JSON.stringify({
 recent:data.recent,history:data.history,topics:data.topics,reports:data.reports
})));
 translateExamples();
}
function translateExamples(){
 const originalExamples=sampleOriginals.get(data);
 const display=zh=>isEnglish()&&Object.hasOwn(data.sampleEnglish,zh)?data.sampleEnglish[zh]:zh;
 for(const [i,chat] of data.recent.entries()){
  const source=originalExamples.recent[i];
  chat.title=display(source.title);
  chat.folder=display(source.folder);
  const card=chat.exampleCard;
  for(const field of ['task','done','next'])card[field]=display(source.exampleCard[field]);
  for(const row of data.board.filter(c=>c.key===card.key&&!c.edited))Object.assign(row,card);
  const report=data.reports[chat.id];
  report.title=chat.title;
  for(const [index,t] of Object.entries(report.examples)){
   const old=originalExamples.reports[chat.id].examples[index];
   for(const field of ['user','final','text','topic','phase'])t[field]=display(old[field]);
  }
 }
 for(const [i,row] of data.history.entries()){
  row.task=display(originalExamples.history[i].task);
  row.done=display(originalExamples.history[i].done);
 }
 for(const topic of data.topics){
  const fixture=originalExamples.topics.find(t=>t.key===topic.key);
  if(fixture)topic.name=display(fixture.name);
 }
 refreshSample();
}
useSample("pro");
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
 if(action==='lite_preview'){
  const turns=Object.entries(data.reports[key].examples).map(([i,t])=>({index:Number(i),text:t.user}));
  return {turns};
 }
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
   case 'shift_reason':
    data.shiftReasons=(data.shiftReasons||[]).filter(x=>x.thread!==key||x.index!==fields.index);
    if(fields.reason!=='clear')data.shiftReasons.push({thread:key,...fields});
    return true;
   case 'topic_preview':topicUI.preview={thread:key,preview:data.reports[key]};return true;
   case 'lite_link':{
    const before=structuredClone(data.topics);
    try{
     for(const p of fields.parts){
      samplePart(key,{...p,name:fields.name});
      key=topicUI.open;
     }
    }catch(err){data.topics=before;throw err}
    break;
   }
   case 'lite_trial':
    data.topics.find(t=>t.key===key).trial=fields.vote==='clear'?null:fields;
    return true;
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
