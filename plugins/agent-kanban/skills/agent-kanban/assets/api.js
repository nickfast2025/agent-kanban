function notice(message=''){ui('state').textContent=uiText(message)}
async function request(action,key,fields){
 /*LOCAL_ONLY*/
 if(data.live){
  const response=await fetch('./action',{method:'POST',headers:{'Content-Type':'application/json','X-Board':'local'},
    body:JSON.stringify({action,key,fields,revision:data.revision})});
  const payload=await response.json();
  if(!response.ok)throw new Error(uiText(payload.error||'操作失败，请刷新后重试。'));
  return payload;
 }
 /*END_LOCAL*/
 throw new Error('请先打开本机交互版。');
}
function applyResponse(action,key,value){
 if(value.board&&value.recent){
  if(action==="lite_link")topicUI.open=value.selected;
  data=value;
  items=data.items;
  review.cache=null;
  return;
 }
 if(action==='split_preview'){splitDraft=value;return}
 if(action==='topic_preview'){topicUI.preview=value;return}
 if(action==='topic_add')topicUI.open=value.selected;
 for(const field of ['revision','topics','stories','periods','checkup','chatFeedback','shiftReasons']){
  if(Object.hasOwn(value,field))data[field]=value[field];
 }
 if(value.report){
  data.reports[value.thread||key]=value.report;
  review.cache=null;
 }
}
async function write(action,key,fields){
 if(!data.live||busy)return false;
 busy=true;
 const messages={refresh:'正在刷新本机记录…',topic_preview:'正在本机整理对话片段…',analyze:'正在读取这条对话的用量…'};
 notice(messages[action]||'正在更新…');
 try{
  const value=await request(action,key,fields);
  applyResponse(action,key,value);
  notice(({refresh:'已刷新',edit:'进度已保存在本机',reset:'已恢复原卡片',unpin:'已移出，原对话保留',
    pin:'已加入对话卡',import:'已导入用量',remove_import:'已移除快照'})[action]||'');
  return true;
 }catch(e){
  notice(e instanceof TypeError?'本机服务未响应，请重新运行 Start-Local.cmd。':e.message);
  return false;
 }finally{busy=false}
}
/*LOCAL_ONLY*/
let tracking=false;
async function syncTurns(){
 const c=currentCard(),rev=data.revision,box=el.querySelector('[data-latest-turn]');
 if(!data.live||busy||tracking||!box||state.view!=='card'||c?.kind!=='project')return;
 tracking=true;
 const button=box.querySelector('button');
 button.disabled=true;button.textContent=tr('更新中…','Updating…');
 try{
  const result=await request('track_turns',c.thread);
  if(data.revision!==rev||!box.isConnected)return;
  const rep=result.report;
  data.reports[c.thread]=rep;data.periods=result.periods;data.checkup=result.checkup;
  if(result.topics)data.topics=result.topics;
  if(result.shiftReasons)data.shiftReasons=result.shiftReasons;
  if(result.chatFeedback)data.chatFeedback=result.chatFeedback;
  review.cache=null;
  if(result.stories)data.stories=result.stories;
  box.innerHTML=latestTurn(rep);
  const gear=el.querySelector('[data-gear]');
  if(gear?.dataset.gear===c.key)gear.outerHTML=storyGear(c);
 }catch{if(box.isConnected)notice('轮次更新失败，保留上次读数。')}
 finally{tracking=false;button.disabled=false;button.textContent=tr('更新轮次','Refresh turns')}
}
function pollTurns(){
 if(document.hidden||state.view!=='card'||currentCard()?.kind!=='project')return;
 const rep=data.reports[currentCard().thread];
 if(rep?.timeline.at(-1)?.status==='open')syncTurns();
}
if(data.live){
 setInterval(pollTurns,30000);
 document.addEventListener('visibilitychange',pollTurns);
}
/*END_LOCAL*/
