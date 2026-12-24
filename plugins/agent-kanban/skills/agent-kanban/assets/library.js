// Chats are whole windows. A topic contains only linked evidence from one or more windows.
const library={home:'all',recent:'chat'};
const isChat=c=>c.kind==='pin';
const isTopic=c=>['topic','project','custom'].includes(c.kind);
const laneOf=c=>isChat(c)?'chat':isTopic(c)?'topic':'task';
function workItems(){
 const onBoard=new Set(data.board.map(c=>c.key));
 const added=(data.topics||[]).filter(g=>!onBoard.has(g.key)).map(g=>({kind:'custom',group:g,state:g.state||'waiting'}));
 return [...data.board.filter(isChat),...added,...data.board.filter(c=>!isChat(c)),...linked().map(t=>({multiTask:t,state:ticketState(t)}))];
}
function sourceCount(key){
 const t=(data.topics||[]).find(g=>g.key===key);
 const stories=data.stories?.[key]||[];
 return new Set([...stories,...(t?.parts||[])].map(r=>r.thread).filter(Boolean)).size;
}
function sourceLabel(key){
 const n=sourceCount(key);
 return n>1?tr('跨 '+n+' 条对话','Across '+n+' chats'):n?tr('来自 1 条对话','From 1 chat'):tr('待关联对话','No linked chats');
}
function laneBar(view,rows){
 const selected=library[view];
 const laneNames={chat:tr('按对话','Chats'),topic:tr('按主题','Topics'),all:tr('全部','All')};
 const laneNotes={
  chat:tr('对话卡跟随原有的 Codex 聊天窗口，一个窗口可以聊多个话题。','A chat card follows one Codex window, including all the topics discussed there.'),
  topic:tr('主题卡只收集同一件事的讨论，可以来自一个或多个窗口。','A topic card follows one subject across one or more chat windows.')
 };
 const lane=(id,note='')=>'<button type="button" data-op="library-lane" data-value="'+id+'" aria-pressed="'+(selected===id)+'">'+
  '<b>'+ico(id==='chat'?'msg':id==='topic'?'book':'all')+laneNames[id]+
  (rows?'<span>'+rows.filter(c=>id==='all'||laneOf(c)===id).length+'</span>':'')+'</b>'+
  (note?'<small>'+note+'</small>':'')+'</button>';
 return '<div class="lib-switch" role="group" aria-label="'+tr('查看方式','Board view')+'">'+(view==='home'?lane('all'):'')+
  lane('chat',laneNotes.chat)+lane('topic',laneNotes.topic)+'</div>';
}
function libraryAction(op,b){
 if(op==='library-lane'){
  state.targetTopic='';
  library[state.view]=b.dataset.value;
  state.page=0;state.term='';
 }else if(op==='library-source'){
  state={...blank,view:'recent',targetTopic:b.dataset.value||''};
  library.recent='chat';
 }else if(op==='library-preview'){
  state={...state,view:'ask',ask:b.dataset.chat,intent:'topic_preview',askFrom:state.view};
 }
 render();
}
function previewPrompt(r){
 const dest=(data.topics||[]).find(g=>g.key===state.targetTopic);
 return bar(tr('从对话提取主题','Extract a topic'),back())+'<section class="ah-card"><strong>'+esc(r.title)+'</strong>'+
  meta(dest?tr('将选中的片段并入「'+dest.name+'」。','Link the selected turns to “'+dest.name+'”.'):tr('可以新建主题，也可以把选中的片段并入已有主题。','Create a topic or link the selected turns to an existing one.'))+
  meta(data.demo?tr('从这条模拟对话中选择相关轮次。刷新演示页即可还原。','Select relevant turns from this sample chat. Reload the demo to reset changes.'):tr('在本机读取这条对话的提问、最终答复和用量，先预览可选片段。确认关联后只保存主题名和轮次引用，刷新时重新读取来源。','Preview the prompts, final answers and usage for this chat on this device. The board saves only the topic name and turn references, then rereads the source on refresh.'))+
  '<div class="ah-cta">'+chatbtn('confirm',r,tr('预览片段','Preview turns'),'ah-go')+btn('back',tr('取消','Cancel'))+'</div></section>';
}
function groupCard(g){
 const attr='data-value="'+esc(g.key)+'"';
 const snippets=(data.stories?.[g.key]||[]).map(storySummary);
 return '<article class="ah-case" data-lane="topic"><span class="ah-mark c0">'+ico('book')+'</span><div>'+
  '<div class="lib-kind">'+tr('主题 · ','Topic · ')+sourceLabel(g.key)+'</div>'+
  '<div class="ah-top">'+btn('topic-open',esc(g.name),'ah-name ah-link',attr)+pill(g.state||'waiting')+'</div>'+
  '<div class="ah-prose">'+esc(snippets.at(-1)||tr('待补充摘要','No summary yet'))+'</div>'+
  '<div class="ah-casefoot">'+cardUsageLink(g)+'</div><button type="button" data-op="topic-open" '+attr+'>'+storyHint(g,true)+'</button></div><div class="ah-side-actions">'+
  btn('topic-open',tr('脉络与详情','Timeline & details'),'',attr)+'</div></article>';
}
// Only localize known automatic fallback messages. Never match a saved note or chat title.
function cardText(card,field){
 const raw=card[field];
 if(card.edited||card.source==='手动便签'||!['project','pin'].includes(card.kind))return raw;
 return ['暂未提取到后续动作','暂无可提炼的进度','本次未能读取对话进度','最近记录中没有可用的进度草稿',
   '当前列表中找不到这条对话','已暂缓，等待重新确认方向','重新确认方向后再继续'].includes(raw)?uiText(raw):raw;
}
function task(c){
 if(c.kind==='custom')return groupCard(c.group);
 if(c.multiTask)return linkedCard(c.multiTask);
 const i=data.board.indexOf(c),status=cardState(c),tag=c.tag||c.task.slice(0,2);
 const attr='data-index="'+i+'"';
 const metric=cardUsageLink(c);
 const tip=c.kind==='project'?(c.edited?tr('手动修订','Edited'):uiText(c.source.split(' · ').slice(0,2).join(' · '))):'';
 const text=c.state==='done'?tr('结果','Result'):c.state==='waiting'?tr('等待','Waiting'):tr('下一步','Next');
 const next=cardText(c,'next')||(c.state==='unknown'?tr('请核对这条自动提取的进度。','Check this draft against the original chat.'):'');
 const title='<button type="button" class="ah-name cursor-interaction" data-op="card" '+attr+'>'+esc(c.task)+'</button>';
 const step=next?'<div class="ah-step"><b>'+text+'</b><span>'+esc(next)+'</span></div>':'';
 const primary=c.thread?route(c.thread,tr('回原对话','Open chat')):'';
 return '<article class="ah-case" data-lane="'+laneOf(c)+'" data-status="'+status+'"><span class="ah-mark c'+(i%4)+'">'+(isChat(c)?ico('msg'):isTopic(c)?ico('book'):esc(tag.slice(0,3)))+'</span><div>'+
  (isChat(c)?'<div class="lib-kind">'+tr('对话 · 完整窗口','Chat · Full window')+'</div>':isTopic(c)?'<div class="lib-kind">'+tr('主题 · ','Topic · ')+sourceLabel(c.key)+'</div>':'')+
  '<div class="ah-top">'+title+cardPill(c)+'</div>'+
  (c.done?'<div class="ah-prose">'+esc(cardText(c,'done'))+'</div>':'')+step+
  '<div class="ah-casefoot">'+(c.kind==='pin'?small(origin(c)):'')+metric+(tip?'<span>'+esc(tip)+'</span>':'')+'</div>'+storyHint(c)+'</div><div class="ah-side-actions">'+primary+(c.projects?.length?splitBtn(c):'')+btn('card',data.stories?.[c.key]?.length?tr('脉络与详情','Timeline & details'):tr('查看详情','View details'),'ah-link',attr)+'</div></article>';
}
function home(){
 const items=workItems().filter(t=>!state.filter||cardState(t)===states[state.filter]);
 const rows=items.filter(c=>library.home==='all'||laneOf(c)===library.home);
 const search=data.tools?.codex||data.recent.length?btn('recent',ico('find')+tr(' 找对话',' Find chats')):'';
 let html=bar(state.filter?labels[state.filter]:tr('最近工作','Recent work'),'<div class="ah-stem">'+pager(rows.length,4)+search+
  (data.live?btn('topics',tr('管理主题','Manage topics')):'')+'</div>')+intro();

 html+=laneBar('home',items);
 html+='<div class="ah-flow">'+(rows.slice(state.page*4,state.page*4+4).map(task).join('')||
  empty(state.filter?tr('此分类下暂无这个状态的事项。','No cards match this status and view.'):tr('在「找对话」中整条加入，或提取片段建立主题。','Open Find chats to add a whole chat or create a topic from selected turns.')))+'</div>';

 return html;
}
function librarySearch(){
 const topics=library.recent==='topic';
 const target=(data.topics||[]).find(g=>g.key===state.targetTopic);
 const prompt=topics?tr('搜索主题名称、脉络或来源对话','Search topics, timelines or source chats'):tr('搜索对话标题、项目目录或模型','Search chat titles, folders or models');
 const header=bar(tr('找对话','Find chats'),back())+laneBar('recent')+
  (topics?'<div class="lib-head">'+small(tr('搜索已整理的主题和关联来源','Search topics and linked chats'))+btn('library-source',tr('从对话提取主题','Extract a topic'))+'</div>':
   target?'<div class="lib-head">'+small(tr('为「'+target.name+'」选择来源对话','Choose a source chat for “'+target.name+'”'))+btn('library-source',tr('取消关联','Cancel linking'))+'</div>':'');
 return header+'<label class="ah-search">'+ico('find')+'<input type="search" aria-label="'+prompt+'" placeholder="'+prompt+'"></label><div data-chats>'+conversations()+'</div>';
}
function conversations(){
 const query=state.term.toLocaleLowerCase().trim();
 const matching=fields=>fields.filter(Boolean).join(' ').toLocaleLowerCase().includes(query);
 function results(rows,unit,draw){
  const isTopicList=unit==='个主题';
  const kind=isTopicList?'topic':'chat';
  const count=tr(rows.length+' '+unit,rows.length+' '+kind+(rows.length===1?'':'s'));
  const top='<div class="ah-strip">'+small(count)+pager(rows.length,6)+'</div>';
  return top+('<div class="lib-results">'+(rows.slice(6*state.page,6*state.page+6).map(draw).join('')||
    empty(query?tr('没有匹配的结果。','No results found.'):tr('暂无'+unit.slice(1)+'，可先选择一条来源对话。',isTopicList?'No topics yet. Choose a source chat to get started.':'No chats available yet.')))+'</div>');
 }
 if(library.recent==='topic'){
  const groups=(data.topics||[]).filter(g=>matching([g.name,...(data.stories?.[g.key]||[]).flatMap(s=>[storySummary(s),data.reports[s.thread]?.title])]));
  return results(groups,'个主题',g=>{
   const attr='data-value="'+esc(g.key)+'"';
   return '<div class="ah-subrow" data-lane="topic"><div class="ah-fill"><strong class="ah-name">'+esc(g.name)+'</strong>'+
    small(tr('主题 · ','Topic · ')+sourceLabel(g.key))+'</div>'+btn('topic-open',tr('查看脉络','View timeline'),'',attr)+btn('library-source',tr('关联片段','Link turns'),'',attr)+'</div>';
  });
 }
 const linked=r=>items.filter(t=>t.thread===r.id);
 const rows=data.recent.filter(r=>matching([r.title,r.folder,r.model,r.progress?.note,labels[byState(r.progress?.state)],...linked(r).map(t=>t.task)]));
 return results(rows,'条对话',r=>{
  const tasks=linked(r),index=data.board.findIndex(t=>t.key==='pin:'+r.id);
  const add=index<0?chatbtn('pin',r,tr('整条加入','Add chat')):btn('card',tr('查看对话卡','View chat card'),'','data-index="'+index+'"');
  const read=data.reports[r.id]?reportBtn(r.id,tr('模型复盘','Model review')):chatbtn('analyze',r,tr('查用量','Check usage'));
  const details=[tr('对话','Chat'),r.folder,when(r.updated),r.model,r.effort].filter(Boolean).join(' · ');
  const extra=r.progress?meta(labels[byState(r.progress.state)]+' · '+r.progress.note):tasks.map(t=>meta(tr('下一步 · ','Next · ')+t.next)).join('');
  return '<div class="ah-subrow" data-lane="chat"><div class="ah-fill"><div class="ah-name">'+esc(r.title)+'</div>'+
   small(details)+extra+'</div><div class="lib-actions">'+(state.targetTopic?'':read+add)+
   (data.live?chatbtn('library-preview',r,state.targetTopic?tr('选择片段','Select turns'):tr('提取主题','Extract topic')):'')+route(r.id,tr('回原对话','Open chat'))+'</div></div>';
 });
}
