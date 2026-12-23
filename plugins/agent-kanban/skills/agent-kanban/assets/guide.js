// Examples and draft text stay inside this dialog. No board actions or API requests.
(()=>{
 const dialog=ui('guide');
 const drafts=[
  ['留言','我的使用场景\n\n最有帮助的地方\n\n希望改进的地方'],
  ['提需求','我在做什么\n\n最不方便的一步\n\n希望看板怎样帮我'],
  ['报问题','系统和看板版本\n\n如何复现\n\n预期结果\n\n实际发生了什么'],
  ['参与开发','我想参与的功能或工具接入\n\n我能提供的开发或测试环境\n\n打算如何验证\n\n需要哪些协助']
 ];
 const samples=[
  ['发现问题','对话 A · 第 3 轮','用户粘贴带空格的关键词时，搜索不到结果。','我搜“ 咖啡 ”没结果，去掉空格就找到了。'],
  ['确认方案','对话 A · 第 6 轮','只去掉首尾空格，保留词语中间的空格。','只处理首尾，中间的空格别动。'],
  ['回归验证','对话 B · 第 2 轮','三组测试通过。下一步检查手机端。','首尾空格、多词搜索、空输入都通过了，手机端还没测。']
 ];
 const link=kind=>{
  if(data.demo)return '';
/*HOST_ONLY*/
 // User-initiated navigation in the local board only.
 const repository='nickfast2025/agent-kanban';

  if(!/^[A-Za-z0-9-]+\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(repository))return '';
  return '<a class="ah-action" target="_blank" rel="noreferrer noopener" href="https://github.com/'+repository+
   (kind===3?'/pulls">查看 Pull Requests':'/issues/new/choose">打开 GitHub Issues')+' '+ico('go')+'</a>';/*END_HOST*/

 };
 const button=(action,title,extra='')=>'<button type="button" class="ah-action" data-help="'+action+'" '+extra+'>'+title+'</button>';
 const voteButtons=[['high','再省一点'],['ok','刚刚好'],['low','多用一点']];
 function showDecision(vote){
  const rec=calibrateAdvice({state:'keep',direction:'→ 平档',title:'保持 high',why:'本次需要核对多组测试，建议先保持当前推理档位。'},
   {model:'示例模型',effort:'high',vote});
  const box=dialog.querySelector('[data-demo-result]');
  box.className='story-why story-'+rec.state;
  box.innerHTML='<b>'+esc(rec.direction+' · '+rec.title)+'</b><div>'+esc(rec.why)+'</div>';
  dialog.querySelectorAll('[data-vote]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.vote===vote)));
  dialog.querySelector('[data-help=reset]').hidden=!vote;
 }
 function example(){
  const rows=samples.map(([phase,place,note,quote])=>'<li><div class="story-line"><strong>'+phase+'</strong><span>'+place+'</span></div>'+
   '<div class="story-note">'+note+'</div><details><summary>查看原文</summary><p>「'+quote+'」</p></details></li>').join('');
  return '<div class="guide-example">模拟案例 · 搜索体验优化</div>'+
   '<h3>1　两种卡片，按需整理</h3><p>按对话，一个窗口一张卡。按主题，可把不同窗口的相关片段放在一张卡里。下面的主题来自两个窗口。</p><p>从工作台点「脉络与详情」。点开下面的原文，看看每一步的依据。</p>'+
   '<ol class="story-list">'+rows+'</ol>'+
   '<h3>2　试试换挡反馈</h3><p>这次用的是 high。点一下你的感受，看看下次建议怎么变。</p>'+
   '<div class="guide-options" role="group" aria-label="模拟档位反馈">'+voteButtons.map(([k,v])=>button('vote',v,'data-vote="'+k+'"')).join('')+
   button('reset','重置')+'</div><div data-demo-result aria-live="polite"></div>'+
   '<p>演示不会保存反馈或切换模型。实际使用时，可在「Token 管家 → 逐轮记录」查看逐轮依据和用量。</p>';
 }
 function community(){
  return '<p>欢迎提需求、报告问题或提交 PR。尤其欢迎一起完善 Claude Code、Cursor、Antigravity 和 Gemini CLI 的接入。</p>'+
   '<div class="guide-options" role="group" aria-label="留言类型">'+drafts.map(([title],i)=>button('kind',title,'data-kind="'+i+'"')).join('')+'</div>'+
   '<label>留言草稿<textarea class="ah-input" rows="7" spellcheck="false" data-draft></textarea></label>'+
   '<p>请删去密钥、私人对话和本机路径。草稿仅在当前页面保留，复制后由你决定是否发送。</p>'+
   '<div class="ah-cta">'+button('copy','复制草稿')+'<span data-guide-link></span><span role="status"></span></div>'+
   (link(0)?'':'<p>请到 Agent Kanban 的 GitHub 仓库提交 Issue 或 PR。仅分享虚构案例。</p>');
 }
 let kind=0;
 function choose(index){
  kind=index;
  dialog.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.kind)===kind)));
  dialog.querySelector('[data-draft]').value=drafts[kind][1];
  dialog.querySelector('[data-guide-link]').innerHTML=link(kind);
  dialog.querySelector('[role=status]').textContent='';
 }
 function open(mode){
  const demo=mode==='demo';
  dialog.innerHTML='<div class="story-top"><h2 id="guide-title">'+(demo?'用法演示':'留言合作')+'</h2>'+button('close','关闭','autofocus')+'</div>'+
   (demo?example():community());
  if(demo)showDecision('');else choose(kind);
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
 }
 dialog.addEventListener('input',e=>{
  if(!e.target.matches('[data-draft]'))return;
  drafts[kind][1]=e.target.value;
  dialog.querySelector('[role=status]').textContent='';
 });
 el.addEventListener('click',async e=>{
  const b=e.target.closest('button[data-help]');
  if(!b)return;
  const action=b.dataset.help;
  if(action==='demo'||action==='community')open(action);
  else if(action==='close')dialog.close();
  else if(action==='vote'||action==='reset')showDecision(b.dataset.vote||'');
  else if(action==='kind')choose(Number(b.dataset.kind));
  else if(action==='copy'){
   const field=dialog.querySelector('[data-draft]'),status=dialog.querySelector('[role=status]');
   if(!field.value.trim()){status.textContent='请先填写草稿。';field.focus();return}
   try{await navigator.clipboard.writeText(field.value);status.textContent='已复制，尚未发送。'}
   catch{field.focus();field.select();status.textContent='已选中，请手动复制。'}
  }
 });
 if(!inline){
  const fromHash=()=>{const name=window.location.hash.slice(1);if(name==='demo'||name==='community')open(name)};
  window.addEventListener('hashchange',fromHash);
  queueMicrotask(fromHash);
  dialog.addEventListener('close',()=>{
   if(/^#(demo|community)$/.test(location.hash))window.history.replaceState(null,'',location.pathname+location.search);
  });
 }
})();
