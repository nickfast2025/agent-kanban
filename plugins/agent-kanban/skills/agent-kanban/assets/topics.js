/*LOCAL_ONLY*/
const topicUI={open:'',adding:false,preview:null};
function topicText(p){
 const r=data.reports[p.thread],a=p.indexes[0],b=p.indexes.at(-1);
 const range=b-a+1===p.indexes.length?turnText(a,b):tr('第 '+p.indexes.join('、')+' 轮','Turns '+p.indexes.join(', '));
 const labels=[...new Set(p.indexes.map(i=>r.activities?.[i]).filter(Boolean))];
 return r.title+' · '+range+(labels.length?' · '+labels.slice(0,3).map(v=>uiText(v)).join(tr('、',', ')):'');
}
function topicFeedback(t){
 const f=t.feedback;
 if(!data.live||!f?.model||!f.effort)return '';
 const choices=Object.entries(effortFeel).map(([key,label])=>btn('topic-feel',label,'','data-value="'+key+'"'+tmSelected(f.vote===key))).join('');
 return '<div class="ew-feel" role="group" aria-label="'+tr('卡片档位反馈','Effort feedback for this card')+'" data-feedback-key="'+esc(f.key)+'">'+
  '<span>'+tr('这次用 ','This time · ')+esc(modelTitle(f.model))+' · '+esc(f.effort)+tr('，下次呢？',' · Next time?')+'</span>'+choices+
  (f.vote?btn('topic-feel',tr('撤销','Undo'),'ah-link','data-value="clear"'):'')+'</div>';
}
function topicDetails(t){
 const card=data.board.find(c=>c.key===t.key);
 const base=[card?.done,card?.next?tr('下一步建议　','Suggested next step · ')+card.next:''].filter(Boolean);
 return '<article class="ew-card"><div class="ew-head"><strong>'+esc(t.name)+'</strong>'+
  btn('topic-add',tr('＋ 关联片段','+ Link turns'),'ah-go')+'</div>'+base.map(meta).join('')+storyPanel(card||t)+topicUsageDetail(t.key)+
  (t.suggestions?.length?'<aside class="tp-hints"><strong>'+tr('这些片段也提到了 ','These turns also mention ')+esc(t.name.split(' · ')[0])+tr('，是同一件事吗？','. Are they about the same topic?')+'</strong>'+
   t.suggestions.map((p,i)=>'<div class="tp-part"><span>'+esc(topicText(p))+'</span><div class="ah-cta">'+route(p.thread,tr('核对','Check source'))+btn('topic-accept',tr('确认并入','Link to topic'),'','data-index="'+i+'"')+'</div></div>').join('')+'</aside>':'')+
  '</article>';
}
function topicPicker(t){
 const pv=topicUI.preview;
 const ids=pv?[pv.thread]:Object.keys(data.reports).filter(k=>data.checkup[k]?.length);
 const report=id=>pv?pv.preview:data.reports[id];
 if(!ids.length)return btn('library-source',tr('选择来源对话','Choose source chat'),'','data-value="'+esc(t?.key)+'"')+btn('topic-cancel',tr('取消','Cancel'));
 if(t)ids.sort((a,b)=>Number(t.parts.some(p=>p.thread===a))-Number(t.parts.some(p=>p.thread===b)));
 return '<section class="ew-card tp-editor"><div class="ew-head"><strong>'+tr('从对话拆出片段','Select turns from a chat')+'</strong>'+btn('topic-cancel',tr('取消','Cancel'))+'</div>'+
  '<label>'+tr('来自哪条对话','Source chat')+'<select data-tp-source class="ah-input">'+ids.map(id=>'<option value="'+esc(id)+'">'+esc(report(id).title)+'</option>').join('')+'</select></label>'+
  (pv?'':btn('library-source',tr('从其他对话选择','Choose another chat'),'','data-value="'+esc(t?.key)+'"'))+
  '<div data-tp-list>'+topicRanges(ids[0])+'</div>'+
  '<label>'+tr('归入哪个主题','Destination topic')+'<select data-tp-dest class="ah-input"><option value="new">'+tr('新建主题','New topic')+'</option>'+
  data.topics.map(g=>'<option value="'+esc(g.key)+'" '+(t===g?'selected':'')+'>'+tr('并入已有主题 · ','Add to · ')+esc(g.name)+'</option>').join('')+'</select></label>'+
  '<input data-tp-name class="ah-input" aria-label="'+tr('新主题名称','New topic name')+'" placeholder="'+tr('给主题起个名字','Name this topic')+'" maxlength="24" '+(t?'hidden':'')+'>'+
  '<div class="ah-cta">'+btn('topic-save',tr('确认关联','Confirm link'),'ah-go')+small(tr('仅保存主题名和轮次引用，不添加整条对话。','Only the topic name and turn references are saved. The rest of the chat stays separate.'))+'</div></section>';
}
function topicRanges(id){
 const r=topicUI.preview?.preview||data.reports[id],ranges=[];
 for(const row of r.timeline.filter(x=>x.status==='completed')){
  const i=row.index,label=[r.topicHints?.[i],r.activities?.[i]&&uiText(r.activities[i])].filter(Boolean).join(' · '),last=ranges.at(-1);
  if(label&&last?.label===label&&last.b+1===i&&i-last.a<100)last.b=i;
  else ranges.push({label,a:i,b:i});
 }
 const opts=ranges.reverse().map(x=>'<option value="'+x.a+','+x.b+'">'+esc((x.label||tr('未识别主题','Unlabeled turns'))+' · '+turnText(x.a,x.b))+'</option>');
 return '<label>'+tr('哪一段','Turns')+'<select data-tp-range class="ah-input"><option value="">'+tr('请选择对话片段','Choose turns')+'</option>'+opts.join('')+'<option value="manual">'+tr('手动指定轮次','Enter turn numbers')+'</option></select></label>'+
  '<div class="tp-bounds" hidden><label>'+tr('起始轮','First turn')+'<input type="number" min="1" class="ah-input"></label><label>'+tr('结束轮','Last turn')+'<input type="number" min="1" class="ah-input"></label></div>';
}
function topicsView(){
 const list=data.topics||[],t=list.find(x=>x.key===topicUI.open);
 const top=bar(t?tr('主题详情','Topic details'):tr('按主题看','Topics'),t?btn('topic-list',state.topicFrom?tr('返回','Back'):tr('返回主题','All topics')):back());
 if(topicUI.adding)return top+topicPicker(t);
 if(t)return top+'<div class="ew" data-lane="topic">'+topicDetails(t)+'</div>';
 return top+'<div class="ew"><div class="ew-head">'+small(tr('同一主题可关联多条对话，原窗口不变。','Link turns from multiple chats without changing the original chats.'))+btn('topic-add',tr('＋ 拆出片段','+ Select turns'),'ah-go')+'</div>'+
  (list.map(g=>{
   const card=data.board.find(c=>c.key===g.key);
   return '<button class="ew-card tp-entry" data-lane="topic" type="button" data-op="topic-open" data-value="'+esc(g.key)+'"><span class="ew-head"><strong>'+esc(g.name)+'</strong>'+
    small(sourceLabel(g.key)+(g.count?' · '+g.count+tr(' 轮',g.count===1?' turn':' turns'):'')+'  ›')+'</span>'+small(card?.done||g.parts.map(topicText).at(-1)||tr('待关联','No turns linked'))+
    storyHint(card||g,true)+(g.suggestions?.length?'<span class="ah-star">'+tr('发现相关片段，待你确认','Related turns found. Review before linking.')+'</span>':'')+'</button>';
  }).join('')||meta(tr('从一段已完成的对话开始，创建第一个主题。','Start your first topic with completed turns from a chat.')))+
  meta(tr('只统计进度依据和已关联的轮次。同一主题内去重，多个主题间可能重叠。更多来源可从「找对话」手动选择。','Usage counts each source or linked turn once per topic. Topics may overlap. Add other sources in Find chats.'))+'</div>';
}
el.addEventListener('change',e=>{
 const t=e.target,box=t.closest('.tp-editor');
 if(!box)return;
 if(t.matches('[data-tp-source]'))box.querySelector('[data-tp-list]').innerHTML=topicRanges(t.value);
 if(t.matches('[data-tp-range]'))box.querySelector('.tp-bounds').hidden=t.value!=='manual';
 if(t.matches('[data-tp-dest]'))box.querySelector('[data-tp-name]').hidden=t.value!=='new';
});
async function topicAction(op,b){
 if(op==='topic-feel'){
  const box=b.closest('[data-gear]'),row=b.closest('[data-feedback-key]');
  const t=feedbackCard(box.dataset.gear);
  if(!t?.feedback||row.dataset.feedbackKey!==t.feedback.key){notice(tr('话题档位已更新，请刷新看板。','The effort setting for this topic changed. Refresh the board.'));return}
  const value=b.dataset.value;
  if(value===t.feedback.vote)return;
  if(!await write('effort_vote',t.feedback.key,value))return;
  const current=feedbackCard(t.key),card=data.board.find(c=>c.key===t.key);
  if(!box.isConnected||!current)return;
  box.outerHTML=storyGear(card||current);
  notice(value==='clear'?tr('已撤销，恢复自动建议。','Feedback removed. Automatic suggestion restored.'):tr('已更新这张卡的建议，模型配置未改变。','Suggestion updated for this card. The model settings are unchanged.'));
  return;
 }
 if(op==='topic-list'){
  if(topicUI.preview){state={...state,view:'recent'};topicUI.preview=null}
  else if(state.topicFrom){state={...state,view:state.topicFrom,topicFrom:''}}
  topicUI.open='';topicUI.adding=false;
 }
 if(op==='topic-open'){
  Object.assign(topicUI,{open:b.dataset.value,adding:false,preview:null});
  if(state.view!=='topics')state={...state,topicFrom:state.view,view:'topics'};
 }
 if(op==='topic-add'){
  topicUI.preview=null;
  topicUI.adding=true;
 }
 if(op==='topic-cancel'){
  if(topicUI.preview){state={...state,view:'recent'};topicUI.preview=null}
  topicUI.adding=false;
 }
 if(op==='topic-accept'){
  const t=data.topics.find(g=>g.key===topicUI.open),p=t?.suggestions[Number(b.dataset.index)];
  if(!p||!await write('topic_add',t.key,{thread:p.thread,first:p.indexes[0],last:p.indexes[0]}))return;
  notice(tr('已关联。原对话保持不变。','Turns linked. The original chat is unchanged.'));
 }
 if(op==='topic-save'){
  const box=b.closest('.tp-editor'),val=k=>box.querySelector('[data-tp-'+k+']').value;
  const choice=val('range');
  if(!choice){notice(tr('请先选择要关联的片段。','Select the turns to link first.'));return}
  const [first,last]=choice==='manual'?[...box.querySelectorAll('input[type="number"]')].map(i=>Number(i.value)):choice.split(',').map(Number);
  if(!await write('topic_add',val('dest'),{thread:val('source'),first,last,name:val('name').trim()}))return;
  topicUI.adding=false;topicUI.preview=null;state.targetTopic='';
 }
 render();
 if(op==='topic-save')notice(tr('已关联。原对话保持不变。','Turns linked. The original chat is unchanged.'));
}
/*END_LOCAL*/
