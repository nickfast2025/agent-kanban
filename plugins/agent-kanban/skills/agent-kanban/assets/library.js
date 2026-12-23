// Chats are whole windows. A topic contains only linked evidence from one or more windows.
const library={home:'all',recent:'chat'};
const isChat=c=>c.kind==='pin';
const isTopic=c=>['topic','project','custom'].includes(c.kind);
const laneOf=c=>isChat(c)?'chat':isTopic(c)?'topic':'task';
const laneNames={chat:'按对话',topic:'按主题',all:'全部'};
const laneNotes={chat:'一个聊天窗口一张卡，保留窗口里的所有话题。',topic:'一个主题一张卡，汇集不同窗口里关于同一件事的讨论。'};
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
 return n>1?'跨 '+n+' 条对话':n?'来自 1 条对话':'待关联对话';
}
function laneBar(view,rows){
 const selected=library[view];
 const lane=(id,note='')=>'<button type="button" data-op="library-lane" data-value="'+id+'" aria-pressed="'+(selected===id)+'">'+
  '<b>'+ico(id==='chat'?'msg':id==='topic'?'book':'all')+laneNames[id]+
  (rows?'<span>'+rows.filter(c=>id==='all'||laneOf(c)===id).length+'</span>':'')+'</b>'+
  (note?'<small>'+note+'</small>':'')+'</button>';
 return '<div class="lib-switch" role="group" aria-label="查看方式">'+(view==='home'?lane('all'):'')+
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
 return bar('从对话提取主题',back())+'<section class="ah-card"><strong>'+esc(r.title)+'</strong>'+
  meta(dest?'将选中的片段并入「'+dest.name+'」。':'可以新建主题，也可以把选中的片段并入已有主题。')+
  meta('在本机读取这条对话的提问、最终答复和用量，先预览可选片段。确认关联后只保存主题名和轮次引用，刷新时重新读取来源。')+
  '<div class="ah-cta">'+chatbtn('confirm',r,'预览片段','ah-go')+btn('back','取消')+'</div></section>';
}
function groupCard(g){
 const attr='data-value="'+esc(g.key)+'"';
 const snippets=(data.stories?.[g.key]||[]).map(x=>x.text);
 return '<article class="ah-case" data-lane="topic"><span class="ah-mark c0">'+ico('book')+'</span><div>'+
  '<div class="lib-kind">主题 · '+sourceLabel(g.key)+'</div>'+
  '<div class="ah-top">'+btn('topic-open',esc(g.name),'ah-name ah-link',attr)+pill(g.state||'waiting')+'</div>'+
  '<div class="ah-prose">'+esc(snippets.at(-1)||'待补充摘要')+'</div>'+
  '<div class="ah-casefoot">'+cardUsageLink(g)+'</div><button type="button" data-op="topic-open" '+attr+'>'+storyHint(g,true)+'</button></div><div class="ah-side-actions">'+
  btn('topic-open','脉络与详情','',attr)+'</div></article>';
}
function task(c){
 if(c.kind==='custom')return groupCard(c.group);
 if(c.multiTask)return linkedCard(c.multiTask);
 const i=data.board.indexOf(c),status=cardState(c),tag=c.tag||c.task.slice(0,2);
 const attr='data-index="'+i+'"';
 const metric=cardUsageLink(c);
 const tip=c.kind==='project'?(c.edited?'手动修订':c.source.split(' · ').slice(0,2).join(' · ')):'';
 const text=c.state==='done'?'结果':c.state==='waiting'?'等待':'下一步';
 const next=c.next||(c.state==='unknown'?'请核对这条自动提取的进度。':'');
 const title='<button type="button" class="ah-name cursor-interaction" data-op="card" '+attr+'>'+esc(c.task)+'</button>';
 const step=next?'<div class="ah-step"><b>'+text+'</b><span>'+esc(next)+'</span></div>':'';
 const primary=c.thread?route(c.thread,'回原对话'):'';
 return '<article class="ah-case" data-lane="'+laneOf(c)+'" data-status="'+status+'"><span class="ah-mark c'+(i%4)+'">'+(isChat(c)?ico('msg'):isTopic(c)?ico('book'):esc(tag.slice(0,3)))+'</span><div>'+
  (isChat(c)?'<div class="lib-kind">对话 · 完整窗口</div>':isTopic(c)?'<div class="lib-kind">主题 · '+sourceLabel(c.key)+'</div>':'')+
  '<div class="ah-top">'+title+cardPill(c)+'</div>'+
  (c.done?'<div class="ah-prose">'+esc(c.done)+'</div>':'')+step+
  '<div class="ah-casefoot">'+(c.kind==='pin'?small(origin(c)):'')+metric+(tip?'<span>'+esc(tip)+'</span>':'')+'</div>'+storyHint(c)+'</div><div class="ah-side-actions">'+primary+(c.projects?.length?splitBtn(c):'')+btn('card',data.stories?.[c.key]?.length?'脉络与详情':'查看详情','ah-link',attr)+'</div></article>';
}
function home(){
 const items=workItems().filter(t=>!state.filter||cardState(t)===states[state.filter]);
 const rows=items.filter(c=>library.home==='all'||laneOf(c)===library.home);
 const search=data.tools?.codex||data.recent.length?btn('recent',ico('find')+' 找对话'):'';
 let html=bar(state.filter?labels[state.filter]:'最近工作','<div class="ah-stem">'+pager(rows.length,4)+search+
  (data.live?btn('topics','管理主题'):'')+'</div>')+intro();

 html+=laneBar('home',items);
 html+='<div class="ah-flow">'+(rows.slice(state.page*4,state.page*4+4).map(task).join('')||
  empty(state.filter?'此分类下暂无这个状态的事项。':'在「找对话」中整条加入，或提取片段建立主题。'))+'</div>';

 return html;
}
function librarySearch(){
 const topics=library.recent==='topic';
 const target=(data.topics||[]).find(g=>g.key===state.targetTopic);
 const prompt=topics?'搜索主题名称、脉络或来源对话':'搜索对话标题、项目目录或模型';
 const header=bar('找对话',back())+laneBar('recent')+
  (topics?'<div class="lib-head">'+small('搜索已整理的主题和关联来源')+btn('library-source','从对话提取主题')+'</div>':
   target?'<div class="lib-head">'+small('为「'+target.name+'」选择来源对话')+btn('library-source','取消关联')+'</div>':'');
 return header+'<label class="ah-search">'+ico('find')+'<input type="search" aria-label="'+prompt+'" placeholder="'+prompt+'"></label><div data-chats>'+conversations()+'</div>';
}
function conversations(){
 const query=state.term.toLocaleLowerCase().trim();
 const matching=fields=>fields.filter(Boolean).join(' ').toLocaleLowerCase().includes(query);
 function results(rows,unit,draw){
  const top='<div class="ah-strip">'+small(rows.length+' '+unit)+pager(rows.length,6)+'</div>';
  return top+('<div class="lib-results">'+(rows.slice(6*state.page,6*state.page+6).map(draw).join('')||
    empty(query?'没有匹配的结果。':'暂无'+unit.slice(1)+'，可先选择一条来源对话。'))+'</div>');
 }
 if(library.recent==='topic'){
  const groups=(data.topics||[]).filter(g=>matching([g.name,...(data.stories?.[g.key]||[]).flatMap(s=>[s.text,data.reports[s.thread]?.title])]));
  return results(groups,'个主题',g=>{
   const attr='data-value="'+esc(g.key)+'"';
   return '<div class="ah-subrow" data-lane="topic"><div class="ah-fill"><strong class="ah-name">'+esc(g.name)+'</strong>'+
    small('主题 · '+sourceLabel(g.key))+'</div>'+btn('topic-open','查看脉络','',attr)+btn('library-source','关联片段','',attr)+'</div>';
  });
 }
 const linked=r=>items.filter(t=>t.thread===r.id);
 const rows=data.recent.filter(r=>matching([r.title,r.folder,r.model,r.progress?.note,labels[byState(r.progress?.state)],...linked(r).map(t=>t.task)]));
 return results(rows,'条对话',r=>{
  const tasks=linked(r),index=data.board.findIndex(t=>t.key==='pin:'+r.id);
  const add=index<0?chatbtn('pin',r,'整条加入'):btn('card','查看对话卡','','data-index="'+index+'"');
  const read=data.reports[r.id]?reportBtn(r.id,'模型复盘'):chatbtn('analyze',r,'查用量');
  const details=['对话',r.folder,when(r.updated),r.model,r.effort].filter(Boolean).join(' · ');
  const extra=r.progress?meta(labels[byState(r.progress.state)]+' · '+r.progress.note):tasks.map(t=>meta('下一步 · '+t.next)).join('');
  return '<div class="ah-subrow" data-lane="chat"><div class="ah-fill"><div class="ah-name">'+esc(r.title)+'</div>'+
   small(details)+extra+'</div><div class="lib-actions">'+(state.targetTopic?'':read+add)+
   (data.live?chatbtn('library-preview',r,state.targetTopic?'选择片段':'提取主题'):'')+route(r.id,'回原对话')+'</div></div>';
 });
}
