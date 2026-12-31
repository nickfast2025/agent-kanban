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

// A card always opens the original trip turn, even after more turns are linked.
const tripWindows={
 'sample-trip-1':{kind:'flight',art:`<svg aria-hidden="true" viewBox="0 0 270 250"><defs><linearGradient id="lt-trip-wing" x1="0" y1="0" x2="0.25" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#abb4fa"/></linearGradient><linearGradient id="lt-trip-body" x2=".35" y2="1"><stop stop-color="#fff"/><stop offset=".5" stop-color="#f6f5ff"/><stop offset="1" stop-color="#a3adf7"/></linearGradient></defs>
<circle cx="140" cy="122" r="103" fill="#cac8ff"/><circle cx="195" cy="65" r="34" fill="#ffad6c"/>
<path d="M16 171q-4-19 15-22c5-29 50-28 53 4 25-2 30 11 27 18M149 201q-4-15 18-17c12-38 52-31 55-5 18-4 31 10 29 22" fill="#fff" opacity=".8"/>
<path d="M16 215Q90 218 116 146" stroke="#6d63c8" stroke-width="4" stroke-dasharray="8 8" fill="none"/>
<g transform="translate(137 117) rotate(-34)"><g fill="#6353ca"><rect x="-4" y="-54" width="36" height="16" rx="8"/><rect x="-4" y="37" width="36" height="16" rx="8"/></g>
<path fill="url(#lt-trip-wing)" stroke="#7e82c9" stroke-width="2" d="M-12 0l-54-95 22 1q6 1 10 7L41 0l-76 88q-5 5-12 5h-19z"/>
<path fill="#5947c5" d="M-82 2l-25-42h15l38 33v13l-38 32h-15z"/>
<path d="M-101 0q21-16 67-16h104c20 0 40 9 40 16S92 16 70 16H-34q-46 0-67-16" fill="url(#lt-trip-body)" stroke="#8486c4" stroke-width="2"/>
<path d="M81-9q14 9 0 18l-6-4q7-5 0-10" fill="#263758"/>
<path d="M-56 0H61" fill="none" stroke="#5441bf" stroke-width="6" stroke-linecap="round" stroke-dasharray="1 12"/>
</g></svg>`},
 'sample-trip-2':{kind:'sight',art:`<svg aria-hidden="true" viewBox="0 0 270 250"><defs><linearGradient id="lt-trip-panda" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#f6f2dc"/></linearGradient></defs>
<circle cx="140" cy="126" r="104" fill="#9be2c4"/>
<path d="M193 214l29-173M49 183L31 49" stroke="#399263" stroke-width="10" stroke-dasharray="38 3" stroke-linecap="round"/>
<g fill="#117758"><path d="M220 121q51-10 41-56-30 7-41 56M220 77q0-40-44-53 6 44 44 53M41 99Q38 58 0 64q6 32 41 35M45 148Q18 108 4 111q1 30 41 37"/></g>
<path fill="#163c38" d="M52 205q2-58 81-58t84 58q-77 53-165 0"/>
<ellipse fill="#f7f5e5" cx="133" cy="201" rx="42" ry="27"/>
<g transform="rotate(-9 135 119)" fill="#152c30"><circle cx="75" cy="65" r="33"/><circle cx="192" cy="65" r="33"/>
<path d="M46 129c0-53 39-91 88-91s91 38 91 91c0 39-41 59-91 59s-88-20-88-59" fill="url(#lt-trip-panda)"/>
<ellipse cx="91" cy="113" rx="21" ry="29" transform="rotate(37 91 113)"/><ellipse cx="174" cy="113" rx="21" ry="29" transform="rotate(-37 174 113)"/>
<g fill="white"><circle cx="98" cy="107" r="6"/><circle cx="168" cy="107" r="6"/></g>
<path d="M123 132q11-5 22 0-2 11-11 11t-11-11"/><path d="M121 147q13 14 26 0" fill="none" stroke="#152c30" stroke-width="4" stroke-linecap="round"/>
<g fill="#ffb2a1"><ellipse cx="75" cy="143" rx="11" ry="5"/><ellipse cx="192" cy="143" rx="11" ry="5"/></g></g>
<path d="M139 154q19-11 31 7-21 3-31-7M152 157q41-25 61-8-29 16-61 8" fill="#47a355"/>
<path d="M142 154l81 57" stroke="#70ae41" stroke-width="7"/><ellipse cx="191" cy="192" rx="20" ry="27" fill="#172e33" transform="rotate(-27 191 192)"/></svg>`},
 'sample-trip-3':{kind:'hotel',art:`<svg aria-hidden="true" viewBox="0 0 270 250"><circle cx="137" cy="124" r="103" fill="#ffd6ab"/>
<path fill="#fff8ed" d="M16 90q0-22 21-20 8-33 39-22l18 42m93 25q1-15 22-14c4-22 35-22 37-1q17 2 17 15"/>
<rect x="33" y="108" width="202" height="104" rx="7" fill="#f09a58"/><rect x="26" y="99" width="216" height="12" rx="6" fill="#a33f21"/>
<rect x="70" y="57" width="129" height="154" fill="#cb592c"/><rect x="84" y="46" width="105" height="166" rx="5" fill="#ffb867"/>
<path d="M75 47h122M60 68h154M24 213h223" stroke="#763c29" stroke-width="9" stroke-linecap="round"/>
<rect x="106" y="10" width="62" height="50" rx="13" fill="#cd5728"/><text x="137" y="48" text-anchor="middle" font-family="Segoe UI" font-size="37" fill="white" font-weight="900">H</text>
<g fill="#543e3c"><rect x="44" y="121" width="16" height="24" rx="3"/><rect x="44" y="158" width="16" height="24" rx="3"/><rect x="96" y="83" width="17" height="24" rx="3"/><rect x="96" y="121" width="17" height="24" rx="3"/><rect x="128" y="83" width="17" height="24" rx="3"/><rect x="128" y="121" width="17" height="24" rx="3"/><rect x="160" y="83" width="17" height="24" rx="3"/><rect x="160" y="121" width="17" height="24" rx="3"/><rect x="207" y="121" width="16" height="24" rx="3"/><rect x="207" y="158" width="16" height="24" rx="3"/></g>
<path d="M104 209v-46h64v46" fill="#644746"/><path d="M136 210v-48" stroke="#ffd29c" stroke-width="4"/>
<path d="M86 164l13-17h72l14 17z" fill="#ee5522"/><path d="M112 147l-9 17h16l6-17m18 0 5 17h16l-9-17" fill="#fff2c5"/>
<path d="M51 213v-23m168 23v-23" stroke="#735033" stroke-width="6"/>
<g fill="#216f5c"><ellipse cx="51" cy="179" rx="19" ry="27"/><ellipse cx="219" cy="179" rx="19" ry="27"/></g></svg>`}
};
function sampleTripCards(rows,control){
 const questions={
  flight:tr('几点飞成都？','When do we fly?'),
  sight:tr('哪天看熊猫？','Which day?'),
  hotel:tr('几点能入住？','When is check-in?')
 };
 const cards=Object.entries(tripWindows).map(([thread,{kind,art}])=>{
  const i=rows.findIndex(r=>r.thread===thread&&r.indexes.includes(1));
  if(i<0)return '';
  const [chat,label]=data.reports[thread].title.split(' · ');
  const copy='<span><small>'+esc(chat)+'</small><strong>'+esc(label)+'</strong><span>'+questions[kind]+'</span></span>';
  return control('source',copy+art,i,'lt-window '+kind);
 }).join('');
 return '<div class="lt-windows">'+cards+'</div>';
}
