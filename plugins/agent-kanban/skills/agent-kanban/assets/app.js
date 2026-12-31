// Navigation only. Dialogs, storage, metrics and card types live in separate files.
const routes={
 home,settings,history,
 card:()=>details(currentCard()),
 recent:librarySearch,
 detail:()=>detail(items[state.detail]),
 ask:()=>explain(data.recent.find(r=>r.id===state.ask)),
 split:()=>splitForm(currentCard()),
 edit:()=>edit(currentCard()),
 remove:()=>bar(tr('移出对话卡','Remove chat card'),back())+meta(tr('停止关注这条对话，同时移除它拆出的项目和对应修订。原对话和手动关联的主题片段保留。','Stop tracking this chat and remove its split projects and edits. The original chat and manually linked topic excerpts will stay intact.'))+
   btn('unpinNow',tr('确认移出','Remove card'),'ah-go')+btn('back',tr('取消','Cancel')),
 topics:()=>topicsView(),
 linked:()=>linkedDetails()
};
const navItems=[['home','all'],['recent','msg'],['history','history'],['manager','chart'],['settings','settings']];
function render(){
 if(lite.render())return;
 const cards=workItems(),view=state.view;
 ui('local').innerHTML='<i></i><span class="ah-when">'+(data.live?tr('本机','Local'):tr('快照','Snapshot'))+' · '+when(data.generated).split(' ').pop()+'</span>'+
   (data.live?btn('refresh',ico('sync')+tr(' 刷新',' Refresh')):small(tr('预览','Preview')));
 if(data.demo)ui('local').innerHTML=btn('sample-reset',ico('sync')+tr(' 还原示例',' Reset demo'));
 ui('counts').innerHTML=labels.map((name,i)=>{
  const count=cards.filter(c=>!i||cardState(c)===states[i]).length;
  return '<button type="button" class="ah-stat" data-op="filter" data-index="'+i+'"'+tmSelected(view==='home'&&state.filter===i)+'>'+
   '<span class="ah-label"><span class="'+['ah-star','ah-blue','ah-yellow','ah-star'][i]+'">'+ico(['all','current','pause','done'][i])+
   '</span>'+name+'</span><strong>'+num(count)+'</strong></button>';
 }).join('');
 ui('tail').innerHTML=navItems.map(([name,icon],i)=>{
  const active=name==='manager'?hubPages.includes(view):name===view;
  return smallButton(name,ico(icon)+menu[i],tmSelected(active));
 }).join('');
 const main=ui('body');
 main.innerHTML=hubPages.includes(view)?hubView():(routes[view]||home)();
 if(view==='recent')main.querySelector('input[type=search]').value=state.term;
 if(view==='models')loadReview();
 /*LOCAL_ONLY*/
 if(view==='overview'&&data.live)monitorRead();
 /*END_LOCAL*/
}
function remember(){
/*HOST_ONLY*/
 if(!inline||!window.openai?.setWidgetState)return;
 const {view,filter,page,card}=state;
 if(['ask','edit','remove','topics','split'].includes(view))return;
 window.openai.setWidgetState({privateContent:{view,filter,page,card},modelContent:null}).catch(()=>{});/*END_HOST*/

}
function navigate(view){
 state={...blank,view};
 if(view==='models')resetReview();
 if(view==='topics')Object.assign(topicUI,{open:'',adding:false,preview:null});
}
function goBack(){
 const prior={ask:state.askFrom,models:state.backReport,topics:state.topicFrom,card:state.from,
  edit:'card',remove:'card',split:'card',detail:currentCard()?'card':'home'};
 const page=prior[state.view]||'home';
 if(page==='home')state={...blank,page:state.view==='card'?state.page:0,filter:state.filter};
 else state.view=page;
}
async function refresh(){
 if(state.view==='edit'&&!window.confirm(tr('刷新将放弃未保存的修订，继续吗？','Discard unsaved edits and refresh?')))return;
 const key=currentCard()?.key,view=state.view,old=state.report;
 if(!await write('refresh'))return;
 if(view==='card'&&key&&data.board.some(c=>c.key===key))state.card=data.board.findIndex(c=>c.key===key);
 else if(hubPages.includes(view)){
  if(view==='models'){
   state.report=data.reports[old]?old:'';
   if(old&&!state.report)resetReview();
  }
 }else if(view==='topics'&&data.topics?.some(t=>t.key===topicUI.open)){
  topicUI.adding=false;topicUI.preview=null;
 }else if(!['home','recent','settings','history'].includes(view))navigate('home');
 render();
}
async function confirmChoice(id){
 if(id!==state.ask||!await write(state.intent,id))return;
 if(state.intent==='topic_preview'){
  topicUI.open=state.targetTopic||'';topicUI.adding=true;
  state={...state,view:'topics',topicFrom:state.askFrom};
 }else if(state.intent==='analyze'){
  review.tab='chat';
  state={...state,view:'models',report:id,backReport:state.askFrom==='models'?state.backReport:state.askFrom};
 }else{
  library.home='all';
  state={...blank,view:'card',card:data.board.findIndex(c=>c.key==='pin:'+id)};
 }
 render();
}
function restore(){
 lite.restore();
 let saved=null;
 /*HOST_ONLY*/
 if(inline)saved=window.openai?.widgetState?.privateContent;
 /*END_HOST*/
 if(saved?.view==='card'&&Number.isInteger(saved.card)&&data.board[saved.card])state={...blank,view:'card',card:saved.card};
 else if(saved&&['recent','history','settings',...hubPages].includes(saved.view))navigate(saved.view);
 else if(['recent',...hubPages].includes(data.view))navigate(data.view);
 if(!inline){
  const hash=location.hash.slice(1);
  const map={monitor:'overview',models:'models',checkup:'tokens',find:'recent',topics:'topics',clarify:'preferences',
    intent:'preferences',multi:'multi',deepseek:'multi',usage:'models',chats:'models',themes:'models',shifts:'models',home:'home'};
  if(Object.hasOwn(map,hash)&&(hash!=='topics'||data.live))navigate(map[hash]);
  if(hash==='chats')review.tab='chat';
  if(hash==='themes')review.tab='topic';
  if(hash==='shifts'&&data.demo){review.tab='topic';state.usageTopic='custom:sample-2'}
  if(hash==='deepseek')state.tool='claude';
  if(hash.startsWith('project=')){
   const project=hash.slice(8).split('&')[0];
   const card=data.board.findIndex(c=>c.kind==='project'&&encodeURIComponent(c.project)===project);
   if(card>=0)state={...blank,view:'card',card};
  }
 }
 render();
 if(!inline&&location.hash==='#shifts')el.querySelector('.sh-panel')?.scrollIntoView({block:'start'});
 if(!inline&&data.live&&location.hash==='#intent')intentExample(el.querySelector('[data-intent-quick]'));
}
el.addEventListener('change',e=>{
 if(e.target.matches('[data-check-thread]')){healthSelect(e.target.value);return}
 if(multiChange(e.target))return;
 if(hubChange(e.target))return;
 if(e.target.matches('[data-unit]'))state.metric=e.target.value;
 else if(e.target.matches('[data-report]'))chooseReport(e.target.value);
 else return;
 render();remember();
});
el.addEventListener('compositionend',e=>{
 if(e.target.matches('[data-intent-title]'))intentPreview(e.target);
});
el.addEventListener('input',e=>{
 if(e.target.matches('[data-intent-title]')){
  if(!e.isComposing)intentPreview(e.target);
  return;
 }
 if(e.target.matches('[data-mt-turn]')){
  const f=codexRange();
  el.querySelector('[data-mt-preview]').innerHTML=rangeSummary({thread:f.thread},data.reports[f.thread],f.first,f.last);
  return;
 }
 if(!e.target.matches('input[type=search]')||lite.active())return;
 state.term=e.target.value;state.page=0;
 el.querySelector('[data-chats]').innerHTML=conversations();
});
const delegatedActions=[
 ['library-',libraryAction],['review-',reviewAction],['shift-',shiftPanel.action],['intent-',intentAction],['hc-',healthAction],
 ['topic-',(op,b)=>topicAction(op,b)],['mt-',(op,b)=>multiAction(op,b)]
];
el.addEventListener('click',async e=>{
 const b=e.target.closest('button[data-op]');
 if(!b||b.disabled||busy)return;
 notice();
 const op=b.dataset.op,idx=Number(b.dataset.index);
 for(const [prefix,handle] of delegatedActions){
  if(op.startsWith(prefix)){await handle(op,b);return}
 }
 if(hubOps.includes(op)){await hubAction(op,b,idx);return}
 if(op==='sample-chat'&&data.demo)return showSample(b.dataset.chat);
 if(op==='sample-reset'&&data.demo){location.reload();return}
 if(op==='refresh')return refresh();
 if(op==='confirm')return confirmChoice(b.dataset.chat);
 if(op==='savecard')return saveEdit(b.closest('form'));
 if(op==='split'){
  const c=data.board[idx];
  if(!c||!await write('split_preview',c.key))return;
  state={...blank,view:'split',card:idx};render();return;
 }
 if(op==='join'){
  if(await write('split_save',currentCard().key,[])){state={...blank};splitDraft=null;render();notice('已恢复原卡片，项目修订仍保留。')}return;
 }
 if(op==='pref-remove'){
  const kind=b.closest('[data-kind-row]').dataset.kindRow;
  if(b.dataset.confirm!=='yes'){b.dataset.confirm='yes';b.textContent=tr('确认移除并保留历史','Remove and keep history');return}
  if(await write('remove_kind',kind)){render();notice('已移除自定义类型，历史任务保留。')}return;
 }
 if(op==='show'){
  const text=el.querySelector('[data-request]');text.hidden=!text.hidden;return;
 }
/*HOST_ONLY*/
 if(op==='check'||op==='chat'){
  if(data.demo)return;
  const box=el.querySelector('[data-request]');
  if(op==='chat'&&!uuid(b.dataset.chat))return;
  const prompt=op==='check'?box.textContent:tr('请在当前 Codex 桌面端打开已有对话 '+b.dataset.chat+'。只切换到原对话，不发消息，不执行任务。','Open existing chat '+b.dataset.chat+' in Codex Desktop. Only switch to the chat. Do not send a message or start a task.');
  if(window.openai?.sendFollowUpMessage){
   b.disabled=true;
   try{await window.openai.sendFollowUpMessage({prompt,title:op==='chat'?tr('回到原对话','Return to chat'):tr('让 Codex 只读核对这个断点','Check this checkpoint in read-only mode')});return}
   catch{}finally{b.disabled=false}
  }
  if(box)box.hidden=false;
  else if(!b.parentElement.querySelector('details')) b.insertAdjacentHTML('afterend','<details open><summary>'+tr('在 Codex 中输入','Enter in Codex')+'</summary><div>'+esc(prompt)+'</div></details>');
  return;
 }
/*END_HOST*/
 if(op==='filter'){library.home='all';state={...blank,filter:idx}}
 else if(op==='card')state={...state,view:'card',card:idx,from:state.view};
 else if(op==='detail')state={...state,view:'detail',detail:idx};
 else if(op==='edit')state.view='edit';
 else if(op==='unpin')state.view='remove';
 else if(op==='unpinNow'){
  if(!await write('unpin',currentCard().key))return;
  navigate('home');
 }else if(op==='reset'){
  const card=currentCard();
  if(data.live){
   if(!window.confirm(tr('清除这张卡片的手动修订并恢复原始内容？','Discard edits and restore the original card?'))||!await write('reset',card.key))return;
   state.card=data.board.findIndex(c=>c.key===card.key);
  }else if(card.original)data.board[state.card]=card.original;
 }else if(op==='pin'||op==='analyze')state={...state,view:'ask',ask:b.dataset.chat,intent:op,askFrom:state.view};
 else if(op==='report'){
  review.tab='chat';
  state={...state,view:'models',report:b.dataset.chat,backReport:state.view};
 }else if(op==='back')goBack();
 else if(op==='prev'||op==='next')state.page+=op==='prev'?-1:1;
 else if(op==='manager')navigate('models');
 else if(Object.hasOwn(routes,op)||hubPages.includes(op))navigate(op);
 else return;
 render();remember();
 if(!b.hasAttribute('data-story-advice')&&!['prev','next','filter'].includes(op)){
  if(op==='recent')ui('body').querySelector('input[type=search]')?.focus({preventScroll:true});
  el.scrollIntoView({block:'start'});
 }
});
el.addEventListener('submit',async e=>{
 if(e.target.matches('[data-split-form]')){
  e.preventDefault();
  const names=new FormData(e.target).getAll('project');
  if(!names.length||names.length>12){notice('请选择 1 至 12 个项目。');return}
  if(!busy&&await write('split_save',currentCard().key,names)){
   splitDraft=null;state={...blank};render();remember();notice('已按项目显示，原对话保持不变。');
  }return;
 }
 if(e.target.matches('[data-new-kind]')){
  e.preventDefault();
  const k=e.target.elements.kind.value.trim();
  if(!busy&&await write('add_kind',k)){render();notice('已添加，输入一句话时会识别该类型。')}return;
 }
 if(!e.target.matches('.ah-edit'))return;
 e.preventDefault();
 await saveEdit(e.target);
});
async function saveEdit(form){
 if(busy)return;
 const fields=Object.fromEntries(new FormData(form));
 if(!fields.task.trim()||!(fields.done.trim()||fields.next.trim())){notice('请填写标题和进度或下一步。');return}
 const card=currentCard();
 if(data.live){
  if(!await write('edit',card.key,fields))return;
  state.card=data.board.findIndex(c=>c.key===card.key);
 }else{
  data.board[state.card]={...card,...fields,edited:true,original:card.original||card};
  notice('已在预览中修改。刷新后还原。');
 }
 state={...state,view:'card'};render();remember();
}
window.addEventListener('hashchange',()=>{
 if(location.hash&&!['#demo','#community'].includes(location.hash))restore();
});
restore();
