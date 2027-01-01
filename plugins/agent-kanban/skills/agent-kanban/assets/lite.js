// Lite uses the same persisted topics, source viewer and token counters as Pro.
const lite=(()=>{
 const available=!inline&&!!data.live;
 let mode='pro', page='topics', topicKey='', draft=null, tried='', usageTab='topics', saving=false;
 const active=()=>mode==='lite';
 const tasks=new Map();
 // Excerpts are kept only for the currently displayed topic, never in a saved link.
 let captions=new Map(),captionTopic='',captionSeq=0;
 function clearCaptions(){
  captions.clear();captionTopic='';captionSeq++;
 }
 function rememberCaptions(t,thread,turns){
  const linked=new Set(t.parts.filter(p=>p.thread===thread).flatMap(p=>p.indexes));
  for(const row of turns||[])if(row.text&&linked.has(row.index))captions.set(thread+':'+row.index,row.text);
 }
 async function displayPrompts(t){
  const seq=++captionSeq;
  captionTopic=t.key;
  const threads=[...new Set(t.parts.filter(p=>p.id).map(p=>p.thread))];
  let missing=false;
  for(const thread of threads){
   if(seq!==captionSeq)return;
   try{
    const {turns}=await request('lite_preview',thread);
    if(seq!==captionSeq)return;
    rememberCaptions(t,thread,turns);
   }catch{missing=true}
  }
  if(seq!==captionSeq)return;
  notice();render();
  if(missing||!captions.size)notice(tr('部分提问无法预览，可点击对应行核对原文。','Some prompts are unavailable. Open the source to check.'));
 }
 const choose=()=>data.topics.find(t=>t.key===topicKey)||data.topics.find(t=>t.parts.length)||data.topics[0];
 const control=(id,label,value='',cls='',extra='')=>'<button type="button" data-lite="'+id+'" data-value="'+esc(value)+'" class="'+cls+'" '+extra+'>'+label+'</button>';
 const selected=value=>'aria-pressed="'+Boolean(value)+'"';
 const switcher=document.createElement('div');
 switcher.className='lt-switch';
 if(available)ui('head').insertBefore(switcher,ui('language'));
 function restore(){
  if(!available)return;
  const hash=location.hash.slice(1),params=new URLSearchParams(hash);
  const explicit=params.get('mode')||new URLSearchParams(location.search).get('mode');
  const deepLink=(hash&&!params.has('lang')&&!params.has('mode'))||(data.view&&data.view!=='home');
  mode=deepLink||((explicit||data.mode)==='pro')?'pro':'lite';
  if(data.demo)useSample(mode);
 }
 function languageChanged(){
  if(draft&&data.demo){
   if(draft.group){
    const translated=discovery.find(data).find(g=>[...g.windows].every(([id,nums])=>
     draft.group.windows.has(id)&&[...nums].every(n=>draft.group.windows.get(id).has(n))));
    if(translated){
     if(draft.name===draft.group.name)draft.name=translated.name;
     draft.group=translated;
    }
   }else if(draft.key!=='new')draft.name=choose().name;
   draft.loaded.clear();
   for(const chat of data.recent)if(!draft.group||draft.group.windows.has(chat.id))preview(chat.id);
  }
 }
 async function changeMode(next){
  if(next===mode)return;
  if((draft||state.view==='edit')&&!confirm(tr('离开会丢弃未保存的修改，继续吗？','Leave and discard unsaved changes?')))return;
  clearCaptions();mode=next;draft=null;tried='';page='topics';review.cache=null;topicUI.preview=null;
  navigate('home');
  if(data.demo)useSample(mode);
  const url=new URL(location.href);
  url.hash='lang='+language+'&mode='+mode;
  try{window.history.replaceState(null,'',url)}catch{}
  render();
  if(!data.demo)try{await request('mode',mode);data.mode=mode}
  catch{notice(tr('本次已切换，未能保存偏好。','Mode changed for this visit only.'))}
 }
 const labels=()=>({topics:tr('我的主题','My topics'),effort:tr('换挡建议','Effort advice'),usage:tr('用量统计','Token usage')});
 function renderLite(){
  if(!available)return false;
  el.classList.toggle('is-lite',active());
  switcher.innerHTML=control('mode',tr('普通版','Lite'),'lite','',selected(active()))+
    control('mode',tr('专业版','Pro'),'pro','',selected(!active()));
  if(!active())return false;
  ui('local').innerHTML=data.demo?btn('sample-reset',ico('sync')+tr(' 还原示例',' Reset demo')):
    control('reload',ico('sync')+tr(' 刷新',' Refresh'),'','ah-action');
  ui('tail').innerHTML='';
  ui('counts').innerHTML='';
  const nav=Object.entries(labels()).map(([key,label],i)=>control('page',ico(['book','spark','chart'][i])+label,key,'',selected(key===page))).join('');
  const t=choose();
  const picker=data.topics.length>1?'<select data-lt-topic aria-label="'+tr('选择主题','Choose topic')+'">'+data.topics.map(x=>'<option value="'+esc(x.key)+'" '+(x===t?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select>':'';
  const toolbar='<div class="lt-tools">'+(page==='usage'?'':picker)+(page==='topics'?control('create',tr('＋ 新建主题','＋ New topic'),'','ah-action ah-go'):'')+'</div>';
  ui('body').innerHTML='<div class="lt-wrap"><nav class="lt-nav">'+nav+(!draft?toolbar:'')+'</nav>'+
    (draft?(draft.group?mergeEditor():editor()):page==='usage'?usageView():
     (page==='topics'?discoveryCard():'')+(!t?welcome():page==='topics'?timeline(t):effort(t)))+'</div>';
  if(page==='usage'&&!draft&&!review.cache)loadTotals();
  return true;
 }
 const dismissed=new Set();
 let suggestion=null;
 function discoveryCard(){
  suggestion=discovery.find(data,dismissed)[0];
  if(!suggestion)return '';
  const n=suggestion.windows.size,name=esc(suggestion.name);
  const message=tr(n+' 个窗口可能都在聊「'+name+'」',n+' chats may be about “'+name+'”');
  const dest=data.topics.find(t=>t.key===suggestion.target),count=suggestion.pending;
  const hint=dest&&count?
   tr('还有 '+count+' 个片段可加入已有主题「'+esc(dest.name)+'」。',count+(count===1?' more turn could':' more turns could')+' join “'+esc(dest.name)+'”.'):
   tr('建议合并到一个主题。只关联你确认的片段，原对话不变。','Group related turns in one topic. Original chats stay intact.');
  const ids=[...suggestion.windows.keys()].slice(0,4);
  const names=ids.map(id=>data.recent.find(c=>c.id===id).title.slice(0,24)).join(' · ');
  const read=data.demo?'':'<small>'+tr('点开后在本机预览 ','Review locally · ')+esc(names)+'</small>';
  return '<aside class="lt-discover">'+ico('spark')+'<div><strong>'+message+'</strong><p>'+hint+'</p>'+read+'</div>'+
   '<div>'+control('dismiss',tr('暂不处理','Not now'),'','lt-link')+
   control('merge',tr('查看并合并','Review & group'),'','ah-action ah-go')+'</div></aside>';
 }
 function linkedRefs(key){
  const t=data.topics.find(t=>t.key===key);
  return new Set((t?.parts||[]).flatMap(p=>p.indexes.map(i=>p.thread+':'+i)));
 }
 function startMerge(){
  captionSeq++;
  const {target:key,name,windows}=suggestion;
  draft={key,name,group:suggestion,loaded:new Map(),chosen:new Set(),linked:linkedRefs(key),unchecked:new Set()};
  render();
  // Large groups stay on demand. The user can preview more chats individually.
  for(const id of [...windows.keys()].slice(0,4))preview(id);
 }
 function mergeEditor(){
  const g=draft.group;
  const option=(key,label)=>'<option value="'+esc(key)+'" '+(draft.key===key?'selected':'')+'>'+esc(label)+'</option>';
  const targets=data.topics.map(t=>option(t.key,t.name)).join('')+option('new',tr('＋ 新建主题','＋ New topic'));
  return '<section class="lt-editor lt-merge"><h2>'+tr('整理「'+esc(g.name)+'」','Group “'+esc(g.name)+'”')+'</h2>'+
   '<p>'+tr('勾选要放在一起的片段，下面可以选已有主题或新建主题。原对话不变。','Check the turns to group. Choose an existing topic or create one below. Original chats stay intact.')+'</p>'+
   '<div data-lt-choices>'+choices()+'</div><div class="lt-destination">'+
   (data.topics.length?'<label>'+tr('合并到','Add to')+'<select data-lt-dest>'+targets+'</select></label>':'')+
   (draft.key==='new'?'<label>'+tr('新主题名称','New topic name')+'<input type="text" data-lt-name maxlength="24" placeholder="'+tr('给主题起个名字','Name your topic')+'" value="'+esc(draft.name)+'"></label>':
    control('new-target',tr('＋ 新建主题','＋ New topic'),'','lt-link'))+
   '</div><div class="lt-footer">'+control('cancel',tr('取消','Cancel'),'','ah-action')+
   control('save',saveLabel(),'','ah-action ah-go',canSave()?'':'disabled')+'</div></section>';
 }
 function countChosen(){
  return [...draft.chosen].filter(ref=>!draft.linked.has(ref)).length;
 }
 function canSave(){
  return countChosen()>0&&![...draft.loaded.values()].includes(null)&&(draft.key!=='new'||!!draft.name.trim());
 }
 function syncSave(){
  const button=el.querySelector('[data-lite=save]');
  if(button&&draft){
   button.textContent=saveLabel();
   button.disabled=!canSave();
  }
 }
 function welcome(){
  if(data.codexProblem){
   const missing=data.codexProblem==='missing';
   return '<div class="lt-empty"><h2>'+tr('还没读到 Codex 对话','Could not load Codex chats')+'</h2><p>'+
    (missing?tr('没有找到 Codex。请先安装或更新 Codex 桌面版，或安装 Codex CLI，再重新双击 Start-Local.cmd。',
     'Codex was not found. Install or update Codex desktop or install the Codex CLI, then reopen Start-Local.cmd.'):
     tr('请先在这台电脑上打开 Codex，确认已登录并能看到聊天记录，然后点「刷新」。',
     'Open Codex on this computer. Check that you are signed in and can see your chats, then select Refresh.'))+'</p></div>';
  }
  return '<div class="lt-empty">'+ico('book')+'<h2>'+tr('把几个窗口里的同一件事放到一起','Bring one topic together across chats')+'</h2><p>'+
   tr('比如新建「成都旅行」，从不同窗口选出机票、景点和酒店。随时点开原文，聊天记录保持不变。','Create “Chengdu trip” and link flights, sights and hotels from different chats. You can always go back to the original.')+'</p>'+
   (data.recent.length?control('create',tr('创建第一个主题','Create my first topic'),'','ah-action ah-go'):meta(tr('暂时没有最近对话。请先在 Codex 聊几句，再点刷新。','No recent chats yet. Start a Codex chat, then refresh.')))+'</div>';
 }
 const countText=u=>tr(u.sources+' 个窗口 · '+(u.count+u.missing)+' 轮对话',u.sources+(u.sources===1?' chat':' chats')+' · '+(u.count+u.missing)+' turns');
 function timeline(t){
  const rows=data.stories[t.key]||[],trip=data.demo&&t.key==='custom:trip';
  const count='<small>'+countText(topicUsage(t,data.reports))+'</small>',name='<h2>'+esc(t.name)+'</h2>';
  const append=control('append',ico('go')+tr(' 添加对话片段',' Link more turns'),'','ah-action');
  const history=control('page',ico('chart')+tr(' 换挡历史',' Effort history'),'effort','ah-action');
  const buttons='<div class="lt-tools">'+history+append+'</div>';
  const panel=trip?'<div class="lt-trip"><div>'+name+count+'</div>'+buttons+'</div>'+sampleTripCards(rows,control):
   '<div class="lt-hero"><div>'+count+name+buttons+'</div></div>';
  const read=!data.demo&&t.parts.some(p=>p.id)?control('prompts',captionTopic===t.key&&captions.size?tr('收起提问','Hide prompts'):tr('显示提问','Show prompts'),'','lt-link'):'';
  const header='<div class="lt-line"><h3>'+tr('对话时间线','Timeline')+'</h3>'+read+'<span>'+tr('按时间排列 · 点击查看原文','Oldest first · Select a turn to read it')+'</span></div>';
  const entries=rows.map((r,i)=>{
   const title=data.reports[r.thread]?.title||tr('原对话','Source chat');
   const kind=data.demo?tripWindows[r.thread]?.kind:'';
   const prompt=captionTopic===t.key&&r.origin==='linked'&&!r.edited?r.indexes.map(i=>captions.get(r.thread+':'+i)).find(Boolean):'';
   const range=r.indexes.length?turnText(r.indexes[0],r.indexes.at(-1)):'';
   const summary=!r.edited&&r.text==='待补充摘要'?'':storySummary(r);
   const desc=prompt||summary||range||title;
   const label=!data.demo&&range&&desc!==range?title+' · '+range:title;
   return '<li>'+control('source','<span class="lt-mark '+(kind||'')+'">'+ico(kind||'msg')+'</span><span class="lt-note"><small>'+esc(label)+'<time>'+esc(when(r.stamp))+'</time></small><strong>'+esc(desc)+'</strong></span>'+ico('right'),i,'lt-entry')+'</li>';
  }).join('');
  return panel+header+(entries?'<ol class="lt-list">'+entries+'</ol>':empty(tr('还没有可显示的片段。','No turns to show yet.')));
 }
 function effort(t){
  const levels={low:tr('快速','Quick'),medium:tr('均衡','Balanced'),high:tr('深入思考','Deep'),xhigh:tr('更深入','Extra deep'),ultra:tr('最高强度','Maximum')};
  const name=k=>levels[k]+' · '+k;
  const refs=[];
  for(const p of t.parts){
   const indexes=new Set(p.indexes);
   refs.push(...(data.reports[p.thread]?.timeline||[]).filter(x=>indexes.has(x.index)));
  }
  const completed=refs.filter(r=>r?.status==='completed');
  const latest=completed.every(r=>Number.isFinite(Date.parse(r.ended_at)))?
   completed.sort((a,b)=>Date.parse(b.ended_at)-Date.parse(a.ended_at))[0]:t.feedback;
  const known=storyEfforts.includes(latest?.effort)?latest.effort:'';
  const trial=t.trial,base=trial?.effort||known;
  const advice=storyAdvice(t);
  const task=tasks.get(t.key)??(!trial&&data.demo&&t.key==='custom:trip'?'list':'auto');
  const plans=[['auto',tr('参考历史','Use history')],['list',tr('整理清单','Make a list')],['compare',tr('比较选项','Compare options')],['plan',tr('综合规划','Plan with constraints')]];
  const taskMenu='<label class="lt-plan">'+tr('接下来要做什么？','What’s next?')+
   '<select data-lt-task>'+plans.map(([v,label])=>'<option value="'+v+'" '+(v===task?'selected':'')+'>'+label+'</option>').join('')+'</select></label>';
  const caution=t.feedback?.caution||refs.some(r=>r&&Object.keys(r.usage_models||{}).some(m=>m!==r.model))||
    t.parts.some(p=>p.indexes.some(i=>['rework','unresolved'].includes(data.checkup[p.thread]?.find(c=>c.index===i)?.outcome)||
     data.reports[p.thread]?.assessmentHints?.[i]?.some(h=>['risk','blocked','incomplete'].includes(h))));
  let delta=0,why=tr('还没有足够的效果记录。可以先用原档，试完再反馈。','Keep the last setting until you have more results.');
  if(task!=='auto'&&base){
   const rank=storyEfforts.indexOf(base);
   if(task==='list'){
    delta=rank>1?-1:0;
    why=data.demo&&t.key==='custom:trip'?
     tr('只整理酒店清单时可以少想一步。要协调航班、入住和看熊猫的时间，再试综合规划。','A hotel checklist is straightforward. To fit your flight, hotel check-in and panda visit into a schedule, try planning with constraints.'):
     tr('整理已有信息通常只需提取和排序。先试较轻的档位，检查有没有漏项。','Extracting and sorting existing information is straightforward. Try lighter effort and check for omissions.');
   }else if(task==='compare'){
    delta=Math.sign(1-rank);
    why=tr('先列出比较条件，逐项核对。价格、日期等关键信息仍要检查。','Compare one criterion at a time. Check important details such as dates and prices.');
   }else{
    delta=rank<2?1:0;
    why=tr('多个条件互相影响，给推理多留一点空间，再核对冲突。','Allow room to reason through competing constraints, then check for conflicts.');
   }
  }else if(trial){
   delta={high:-1,ok:0,low:1}[trial.vote];
   why=tr('根据你对这个主题的反馈，下一次处理类似问题时可以这样选。','Based on your feedback for this topic, try this for similar questions.');
  }else if(advice.state==='up'||advice.state==='down'){
   delta=advice.state==='up'?1:-1;why=advice.why;
  }else if(advice.state==='keep')why=advice.why;
  if(delta<0&&(caution||advice.mismatch||advice.state==='up'||trial?.vote==='low')){
   delta=0;why=tr('还有问题需要核对，建议先保持原档。','Check the outstanding issues before lowering effort.');
  }
  const target=storyEfforts[storyEfforts.indexOf(base)+delta]||base;
  const headline=!base?tr('暂时没有档位记录','No effort recorded yet'):
   (target===base?tr('→ 保持 ','→ Keep '):delta<0?tr('↓ 下次降到 ','↓ Try lower · '):tr('↑ 下次升到 ','↑ Try higher · '))+name(target);
  const options=storyEfforts.map(k=>'<option value="'+k+'" '+((tried||trial?.effort||known)===k?'selected':'')+'>'+name(k)+'</option>').join('');
  const votes=[['low',tr('不够好','Too shallow')],['ok',tr('刚刚好','Just right')],['high',tr('还能再省','Try less')]];
  return (base?taskMenu:'')+'<div class="lt-advice"><small>'+esc(t.name)+' · '+(trial?tr('上次试用','Last tried'):tr('最近一轮','Last linked turn'))+' '+(base?name(base):'—')+'</small><h2>'+headline+'</h2><p>'+esc(base?why:tr('可以在下方记录实际试过的档位。','You can rate a setting you tried below.'))+'</p></div>'+
   shiftPanel.lite(t.key)+
   '<details class="lt-help"><summary>'+tr('怎么换挡？','How do I change effort?')+'</summary>'+tr('回到 Codex，在输入框附近打开模型或推理强度菜单，选择可用档位。这里只给建议，不会修改你的设置。','In Codex, open the model or reasoning menu near the prompt and choose an available level. This board never changes your settings.')+'</details>'+
   '<div class="lt-rating"><h3>'+tr('换挡后，回答怎么样？','How was the answer after switching?')+'</h3><label>'+tr('实际试过的档位','Level you tried')+' <select data-lt-level><option value="">'+tr('请选择','Select')+'</option>'+options+'</select></label>'+
   '<div class="lt-votes">'+votes.map(([v,name])=>control('vote',name,v,'ah-action',selected(trial?.vote===v&&(!tried||trial.effort===tried)))).join('')+'</div>'+
   (trial?'<span>'+tr('已记录，反馈会影响本主题下次建议。','Saved for future suggestions on this topic.')+'</span> '+control('vote',tr('撤销','Undo'),'clear','lt-link'):'')+'</div>';
 }
 async function loadTotals(){
  const box=el.querySelector('[data-lt-load]'),snapshot=data;
  if(!box)return;
  try{
   const totals=await request('recent_usage','recent');
   if(data!==snapshot||!box.isConnected)return;
   review.cache=totals;render();
  }catch{box.innerHTML=control('retry',tr('读取失败，点此重试','Could not read usage. Retry'),'','ah-action')}
 }
 function usageView(){
  const u=review.cache;
  if(!u)return '<p data-lt-load>'+tr('正在汇总用量…','Loading totals…')+'</p>';
  const group=usageTab==='topics';
  const rows=group?data.topics.map(t=>({name:t.name,...topicUsage(t,data.reports)})):
    data.recent.map(c=>({name:c.title,total:u.byChat[c.id]}));
  return '<section class="lt-advice"><small>'+tr('最近对话总用量 · 含缓存','Recent chat usage · Including cache')+'</small><h2>'+num(u.indexed?u.inclusive:null)+' <small>Tokens</small></h2>'+
   '<p>'+tr('已统计 '+u.indexed+' / '+u.scope+' 个窗口。主题只算选中的对话，重复的轮次只计一次。各主题可能重叠，请勿相加。','Counted '+u.indexed+' of '+u.scope+' chats. Each linked turn counts once per topic. Topics may overlap, so do not sum the rows.')+'</p></section>'+
   '<div class="lt-votes">'+control('tab',tr('按主题','By topic'),'topics','ah-action',selected(group))+control('tab',tr('按窗口','By chat'),'chats','ah-action',selected(!group))+'</div>'+
   (rows.map(r=>'<div class="lt-line lt-total"><span>'+esc(r.name)+(group?' · '+countText(r):'')+'</span><strong>'+(r.missing&&r.total!=null?tr('部分 ','Partial '):'')+num(r.total)+'</strong></div>').join('')||empty(tr('暂无记录','No records')));
 }

 function startEditor(add){
  captionSeq++;
  const t=add?choose():null;
  draft={key:t?.key||'new',name:t?.name||'',loaded:new Map(),chosen:new Set(),linked:linkedRefs(t?.key)};
  if(data.demo)for(const c of data.recent)preview(c.id);
  render();
  ui('body').querySelector('[data-lt-name]')?.focus();
 }
 async function preview(id){
  const current=draft;
  if(!current)return;
  current.loaded.set(id,null);
  updateChoices();
  try{
   const {turns}=await request('lite_preview',id);
   if(draft!==current)return;
   current.loaded.set(id,turns);
   if(current.group){
    const indexes=current.group.windows.get(id);
    for(const row of turns){
     const ref=id+':'+row.index;
     if(indexes.has(row.index)&&!current.unchecked.has(ref))current.chosen.add(ref);
    }
   }
  }catch{if(draft!==current)return;current.loaded.delete(id);notice(tr('读取失败，请重试。','Could not read this chat. Retry.'))}
  if(draft===current)updateChoices();
 }
 function editor(){
  const adding=draft.key!=='new';
  return '<section class="lt-editor"><h2>'+esc(adding?draft.name:tr('新建主题','New topic'))+'</h2>'+
   (adding?'':'<label>'+tr('主题名称','Topic name')+'<input type="text" data-lt-name maxlength="24" placeholder="'+tr('例如 成都行程','e.g. Chengdu itinerary')+'" value="'+esc(draft.name)+'"></label>')+
   '<p>'+tr('根据标题和已读片段推荐。勾选需要的几轮，原对话不变。','Suggestions use titles and loaded turns. Select only what belongs here. Original chats stay intact.')+
   (data.demo?'':tr('点「查看片段」才在本机读取该窗口。',' Click Preview to read a chat locally.'))+'</p>'+
   '<div data-lt-choices>'+choices()+'</div><div class="lt-footer">'+control('cancel',tr('取消','Cancel'),'','ah-action')+
   control('save',saveLabel(),'','ah-action ah-go')+'</div></section>';
 }
 function saveLabel(){
  const label=!draft.group?tr('添加所选片段','Link selected turns'):
   draft.key==='new'?tr('创建并添加','Create & add'):tr('确认添加','Confirm');
  return label+' ('+countChosen()+')';
 }
 function updateChoices(){
  const box=el.querySelector('[data-lt-choices]');
  if(box&&draft){box.innerHTML=choices();syncSave()}
 }
 function choices(){
  const terms=draft.name.toLowerCase().match(/[a-z0-9]{2,}|[\u3400-\u9fff]+/g)||[];
  const tokens=terms.flatMap(w=>w.length>2&&/[\u3400-\u9fff]/.test(w)?Array.from({length:w.length-1},(_,i)=>w.slice(i,i+2)):[w]);
  // A small, transparent vocabulary helps when the topic and chat use different terms.
  if(/旅[行游]|自由行|日游|\b(?:trip|travel|holiday|vacation)\b/i.test(draft.name)){
   tokens.push('机票','航班','酒店','住宿','景点','行程','旅行','旅游','flight','hotel','itinerary','sightseeing');
  }
  const match=text=>tokens.some(v=>String(text||'').toLowerCase().includes(v));
  const chats=data.recent.filter(c=>!draft.group||draft.group.windows.has(c.id)).map(c=>{
   const turns=draft.loaded.get(c.id);
   const suggested=draft.group||match(c.title)||turns?.some(t=>match(t.text))||Object.values(data.reports[c.id]?.topicHints||{}).some(match);
   const indexes=draft.group?.windows.get(c.id);
   const matches=indexes?.size?turns?.filter(r=>indexes.has(r.index)):draft.group?
    turns?.slice().sort((a,b)=>Number(discovery.mentions(b.text,draft.group.name))-Number(discovery.mentions(a.text,draft.group.name))):turns;
   return {c,turns:matches??turns,suggested:!!suggested};
  }).sort((a,b)=>Number(b.suggested)-Number(a.suggested));
  return chats.map(({c,turns,suggested})=>{
   const action=turns===undefined?control('preview',tr('查看片段','Preview'),c.id,'lt-link'):
    turns===null?tr('读取中…','Loading…'):'';
   return '<div class="lt-choice"><div class="lt-line"><strong>'+esc(c.title)+'</strong>'+
    (suggested&&!draft.group?'<small>'+tr('可能相关','Suggested')+'</small>':'')+action+'</div>'+
    (turns?.map(t=>{
     const ref=c.id+':'+t.index,exists=draft.linked.has(ref);
     return '<label><input type="checkbox" data-lt-check value="'+esc(ref)+'" '+(exists?'disabled checked':draft.chosen.has(ref)?'checked':'')+'><span>'+
       esc(t.text||tr('第 '+t.index+' 轮','Turn '+t.index))+'</span>'+
       (exists?small(tr('已关联','Linked')):(draft.group?discovery.mentions(t.text,draft.group.name):match(t.text))?small(tr('匹配','Match')):'')+'</label>';
    }).join('')??'')+(turns?.length===0?meta(tr('暂无完整对话','No completed turns')):'')+'</div>';
  }).join('')||empty(tr('没有最近对话。','No recent chats.'));
 }
 async function save(){
  const name=draft.key==='new'?draft.name.trim():data.topics.find(t=>t.key===draft.key)?.name;
  if(draft.key==='new'&&(!/^[\p{L}\p{N}_][\p{L}\p{N}_ +.-]{0,23}$/u.test(name)||/^(?:__proto__$|constructor$|prototype$|sk-|ghp_|github_pat_|akia|aiza)/i.test(name))){
   notice(tr('请用 1 到 24 个字命名，可以包含空格。','Use 1–24 letters or numbers. Spaces are allowed.'));return;
  }
  if(draft.key==='new'&&data.topics.some(t=>t.name.toLowerCase()===name.toLowerCase())){
   notice(tr('已有同名主题，请直接在原主题添加片段。','That topic exists. Link more turns from its timeline.'));return;
  }
  const parts=[];
  for(const [id,turns] of draft.loaded){
   for(const row of turns||[]){
    if(!draft.chosen.has(id+':'+row.index)||draft.linked.has(id+':'+row.index))continue;
    const prev=parts.at(-1);
    if(prev?.thread===id&&prev.last+1===row.index&&row.index-prev.first<100)prev.last++;
    else parts.push({thread:id,first:row.index,last:row.index});
   }
  }
  if(!parts.length){notice(tr('请先勾选对话片段。','Select at least one turn.'));return}
  if(parts.length>80){notice(tr('一次最多添加 80 段，请分批添加。','Link up to 80 selections at a time.'));return}
  if(!await write('lite_link',draft.key,{parts,name}))return;
  topicKey=topicUI.open;
  if(!data.demo){
   if(captionTopic!==topicKey)clearCaptions();
   captionTopic=topicKey;
   for(const [thread,turns] of draft.loaded)rememberCaptions(choose(),thread,turns);
  }
  if(draft.group)dismissed.add(draft.group.key);
  draft=null;tried='';render();
  notice(tr('已添加，原对话保持不变。','Linked. The original chats are unchanged.'));
 }
 el.addEventListener('input',e=>{
  if(!e.target.matches('[data-lt-name]'))return;
  draft.name=e.target.value;
  if(!draft.group)updateChoices();else syncSave();
 });
 el.addEventListener('change',e=>{
  const field=e.target;
  if(field.matches('[data-lt-task]')){tasks.set(choose().key,field.value);render()}
  if(field.matches('[data-lt-topic]')){clearCaptions();topicKey=field.value;tried='';render()}
  if(field.matches('[data-lt-level]')){
   tried=field.value;
   for(const b of el.querySelectorAll('.lt-votes button'))b.setAttribute('aria-pressed',String(choose().trial?.effort===tried&&choose().trial?.vote===b.dataset.value));
  }
  if(field.matches('[data-lt-dest]'))setDestination(field.value);
  if(field.matches('[data-lt-check]')){
   draft.chosen[field.checked?'add':'delete'](field.value);
   if(draft.group)draft.unchecked[field.checked?'delete':'add'](field.value);
   syncSave();
  }
 });
 function setDestination(key){
  draft.key=key;draft.linked=linkedRefs(key);
  if(key==='new'&&data.topics.some(t=>t.name.toLowerCase()===draft.name.toLowerCase()))draft.name='';
  render();
  el.querySelector('[data-lt-name]')?.select();
 }
 el.addEventListener('click',async e=>{
  const b=e.target.closest('[data-lite]');
  if(!b||busy||saving)return;
  const {lite:op,value}=b.dataset;
  notice();
  if(op==='mode')return changeMode(value);
  if(op==='merge')return startMerge();
  if(op==='new-target')return setDestination('new');
  if(op==='dismiss'){dismissed.add(suggestion.key);render();return}
  if(op==='create'||op==='append')return startEditor(op==='append');
  if(op==='preview')return preview(value);
  if(op==='prompts'){
   if(captions.size){clearCaptions();render();return}
   b.disabled=true;notice(tr('正在本机读取关联窗口…','Loading linked chats locally…'));
   await displayPrompts(choose());return;
  }
  if(op==='source')return storySource(choose().key,data.stories[choose().key][Number(value)]);
  if(op==='save'){saving=true;try{await save()}finally{saving=false}return}
  if(op==='reload'){
   if(draft&&!confirm(tr('放弃未保存的选择并刷新？','Discard your selection and refresh?')))return;
   if(!await write('refresh'))return;
   clearCaptions();
   draft=null;tried='';
  }
  if(op==='vote'){
   const t=choose(),effort=value==='clear'?t.trial.effort:el.querySelector('[data-lt-level]').value;
   if(!effort){notice(tr('请选择试过的档位。','Choose the level you tried.'));return}
   if(!await write('lite_trial',t.key,{effort,vote:value}))return;
   tasks.delete(t.key);
   tried='';
  }
  if(op==='tab')usageTab=value;
  if(op==='cancel')draft=null;
  if(op==='page'){
   captionSeq++;
   if(draft&&!confirm(tr('放弃未保存的选择？','Discard your selection?')))return;
   draft=null;page=value;tried='';
  }
  render();
 });
 paths.flight='M3 12l7 2 8-9c3-3 5-1 3 2l-7 8 1 6-2 1-3-5-4 2-3-1 3-3z M12 10L3 6l2-2 11 2';
 paths.hotel='M3 21V3h13v18m0-11h5v11M7 7h1m3 0h1m-5 4h1m3 0h1m-5 10v-5h5v5M1 21h22';
 paths.sight='M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0';
 return {active,available,mode:()=>mode,render:renderLite,restore,languageChanged};
})();
