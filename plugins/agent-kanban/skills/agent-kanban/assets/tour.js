// A short walkthrough of actual controls. No demo clicks, model requests or card changes.
(()=>{
 const panel=document.createElement('aside');
 panel.className='ah-tour';
 panel.hidden=true;
 panel.setAttribute('role','region');
 panel.setAttribute('aria-labelledby','tour-name');
 el.append(panel);
 let index=0,target=null,timer=0,paused=false,active=false,returnFocus=null;
 const steps=()=>{
  const hasCards=!!el.querySelector('.ah-case .story-hint');
  return [
   ['[data-op="library-lane"][data-value="chat"]',
    tr('对话跟着窗口走','A chat is one Codex window'),
    tr('一张对话卡保留一个 Codex 聊天窗口。先聊搜索、再聊优惠券，都留在这里。','One chat card keeps the whole window, even if you switch from search to coupons.')],
   ['[data-op="library-lane"][data-value="topic"]',
    tr('主题跟着内容走','A topic follows one subject'),
    tr('隔天再聊搜索，哪怕换了窗口，也能把相关轮次放在一起，跳过中间的优惠券讨论。','Collect search updates across days or windows, leaving out the coupon discussion in between.')],
   ['[data-op="recent"]',
    tr('自己决定收进哪一张卡','Choose what to keep'),
    tr('在「找对话」里选「整条加入」保留窗口，或选「提取主题」只关联需要的片段。','In Find chats, add the entire chat or extract a topic from selected turns.')],
   [hasCards?'.ah-case .ah-side-actions button:last-child':'[data-op="topics"]',
    tr('沿着脉络回看','Follow the timeline'),
    tr('打开卡片看问题如何解决。「查看原文」核对依据，「微调」只改看板摘要。','Open a card to trace the work. Check the source or edit the summary without changing the chat.')],
   [hasCards?'.ah-case .story-hint':'[data-op="manager"]',
    tr('换挡由你决定','You control reasoning effort'),
    hasCards?tr('卡片会建议升档、降档或平档。点开反馈使用感受，看板不会替你切换模型。','Cards suggest raising, lowering or keeping effort. Your feedback guides the next suggestion. Nothing switches automatically.'):
    tr('添加卡片后会显示换挡建议。到「Token 管家」查看用量和逐轮依据。','Add a card for effort suggestions. Token manager shows the usage and evidence for each turn.')]
  ];
 };
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 function place(){
  if(!active||!target?.isConnected)return;
  const r=target.getBoundingClientRect();
  const h=panel.offsetHeight,w=panel.offsetWidth,space=innerHeight-r.bottom;
  const below=space>h+16||space>=r.top;
  const x=clamp(r.left+r.width/2-w/2,10,innerWidth-w-10);
  const y=clamp(below?r.bottom+14:r.top-h-14,8,innerHeight-h-8);
  panel.style.left=x+'px';panel.style.top=y+'px';
  panel.style.setProperty('--pointer',clamp(r.left+r.width/2-x,22,w-22)+'px');
  panel.dataset.side=below?'below':'above';
 }
 function removeMark(){
  clearTimeout(timer);
  target?.classList.remove('ah-tour-target');
  target=null;
 }
 function finish(){
  if(!active)return;
  removeMark();active=false;
  const focused=panel.contains(document.activeElement);
  panel.hidden=true;
  if(focused)(returnFocus||el.querySelector('[data-help="demo"]')).focus({preventScroll:true});
  if(!data.demo&&data.live&&!data.tourSeen){
   data.tourSeen=true;
   request('tour_seen','welcome').catch(()=>{data.tourSeen=false});
  }
  if(data.demo&&!location.hash){
   try{window.history.replaceState(null,'','#tour-done')}catch{}
  }
 }
 function schedule(){
  clearTimeout(timer);
  if(!paused&&!document.hidden)timer=setTimeout(()=>{index++;show()},4000);
 }
 function show(){
  if(!active)return;
  removeMark();
  if(state.view!=='home'||index>=steps().length){finish();return}
  const [selector,title,body]=steps()[index];
  target=el.querySelector(selector)||el.querySelector('.lib-switch');
  if(!target){finish();return}
  target.classList.add('ah-tour-target');
  const previous=panel.contains(document.activeElement)?document.activeElement.dataset.tour:null;
  const control=(name,label,extra='')=>'<button type="button" data-tour="'+name+'" '+extra+'>'+label+'</button>';
  panel.innerHTML='<div class="tour-line"><span>'+tr('看板导览','Board tour')+' · '+(index+1)+' / 5</span>'+
    control('skip',tr('跳过','Skip'))+'</div><div aria-live="polite" aria-atomic="true"><strong id="tour-name">'+title+'</strong><p>'+body+'</p></div>'+
    '<div class="tour-line">'+control('pause',paused?tr('继续','Resume'):tr('暂停','Pause'))+
    '<div>'+control('prev',tr('上一步','Back'),index?'':'disabled')+
    control('next',index===4?tr('完成','Done'):tr('下一步','Next'))+'</div></div>';
  panel.hidden=false;
  const rect=target.getBoundingClientRect();
  if(rect.top<8||rect.bottom>innerHeight-8||Math.max(rect.top,innerHeight-rect.bottom)<panel.offsetHeight+18)
   target.scrollIntoView({block:'center',behavior:'instant'});
  place();
  if(previous)panel.querySelector('[data-tour="'+previous+'"]')?.focus({preventScroll:true});
  schedule();
 }
 function start(replay){
  if(inline||busy)return;
  returnFocus=replay?el.querySelector('[data-help="demo"]'):null;
  if(state.view!=='home'){
   if(state.view==='edit'&&!window.confirm(tr('离开编辑页并开始导览？未保存的修改会丢失。','Leave the editor and start the tour? Unsaved edits will be lost.')))return;
   navigate('home');render();
  }
  index=0;active=true;paused=false;show();
  if(replay)panel.querySelector('[data-tour="pause"]')?.focus({preventScroll:true});
 }
 panel.addEventListener('click',e=>{
  const op=e.target.closest('[data-tour]')?.dataset.tour;
  if(!op)return;
  if(op==='skip'){finish();return}
  if(op==='pause')paused=!paused;
  if(op==='prev')index=Math.max(0,index-1);
  if(op==='next')index++;
  show();
 });
 el.addEventListener('click',e=>{
  if(e.target.closest('[data-replay-tour]')){
   ui('guide').close();
   start(true);return;
  }
  if(active&&!panel.contains(e.target)&&!e.target.closest('.ah-language'))finish();
 },true);
 window.addEventListener('keydown',e=>{if(active&&e.key==='Escape')finish()});
 window.addEventListener('resize',place);
 window.addEventListener('scroll',place,{passive:true});
 document.addEventListener('visibilitychange',()=>{if(active)schedule()});
 el.querySelector('[data-language]').addEventListener('change',()=>{if(active)show()});
 if(!lite.active()&&!inline&&!data.tourSeen&&!location.hash&&state.view==='home'&&(data.live||data.demo))start(false);
})();
