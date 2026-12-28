// Examples and draft text stay inside this dialog. No board actions or API requests.
(()=>{
 const dialog=ui('guide');
 const draftEdits=new Map();
 const drafts=()=>[
  [tr('留言','Feedback'),tr('我的使用场景\n\n最有帮助的地方\n\n希望改进的地方','How I use the board\n\nWhat helped most\n\nWhat I would improve')],
  [tr('提需求','Request a feature'),tr('我在做什么\n\n最不方便的一步\n\n希望看板怎样帮我','What I’m doing\n\nWhere I get stuck\n\nHow the board could help')],
  [tr('报问题','Report a bug'),tr('系统和看板版本\n\n如何复现\n\n预期结果\n\n实际发生了什么','OS and board version\n\nSteps to reproduce\n\nExpected result\n\nActual result')],
  [tr('参与开发','Contribute'),tr('我想参与的功能或工具接入\n\n我能提供的开发或测试环境\n\n打算如何验证\n\n需要哪些协助','Feature or integration I’d like to work on\n\nDevelopment or test environment\n\nHow I’ll test it\n\nWhere I need help')]
 ];
 const samples=()=>isEnglish()?[
  ['Bug report','Chat A · Turn 3','Pasted search terms with extra spaces returned no results.','Searching for “ coffee ” found nothing. Removing the spaces worked.'],
  ['Decision','Chat A · Turn 6','Trim spaces only at the start and end of a query.','Keep the spaces between words.'],
  ['Regression test','Chat B · Turn 2','Three tests passed. Mobile checks are next.','Extra spaces, multi-word searches and empty input all passed. I still need to test on mobile.']
 ]:[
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
   (kind===3?'/pulls">'+tr('查看 Pull Requests','View pull requests'):'/issues/new/choose">'+tr('打开 GitHub Issues','Open GitHub Issues'))+' '+ico('go')+'</a>';/*END_HOST*/

 };
 const button=(action,title,extra='')=>'<button type="button" class="ah-action" data-help="'+action+'" '+extra+'>'+title+'</button>';
 const voteButtons=()=>[['high',tr('再省一点','Use less')],['ok',tr('刚刚好','Just right')],['low',tr('多用一点','Use more')]];
 function showDecision(vote){
  const rec=calibrateAdvice({state:'keep',direction:tr('→ 平档','→ Keep'),title:tr('保持 high','Stay at high'),why:tr('本次需要核对多组测试，建议先保持当前推理档位。','This task requires several checks. Keep the current reasoning effort for now.')},
   {model:tr('示例模型','Demo model'),effort:'high',vote});
  const box=dialog.querySelector('[data-demo-result]');
  box.className='story-why story-'+rec.state;
  box.innerHTML='<b>'+esc(rec.direction+' · '+rec.title)+'</b><div>'+esc(rec.why)+'</div>';
  dialog.querySelectorAll('[data-vote]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.vote===vote)));
  dialog.querySelector('[data-help=reset]').hidden=!vote;
 }
 function example(){
  const rows=samples().map(([phase,place,note,quote])=>'<li><div class="story-line"><strong>'+phase+'</strong><span>'+place+'</span></div>'+
   '<div class="story-note">'+note+'</div><details><summary>'+tr('查看原文','View source')+'</summary><p>'+tr('「','“')+quote+tr('」','”')+'</p></details></li>').join('');
  return '<button type="button" class="ah-action ah-go" data-replay-tour>'+tr('重看 20 秒导览','Replay 20-second tour')+'</button>'+
   '<div class="guide-example">'+tr('模拟案例 · 搜索体验优化','Example · Improving search')+'</div>'+
   '<h3>'+tr('1　两种卡片，按需整理','1. Choose a chat or a topic')+'</h3><p>'+tr('按对话，一个窗口一张卡。按主题，可把不同窗口的相关片段放在一张卡里。下面的主题来自两个窗口。','A chat card keeps one entire conversation. A topic card groups related turns across chats. This example follows a search bug across two chats.')+'</p><p>'+tr('从工作台点「脉络与详情」。点开下面的原文，看看每一步的依据。','Open the timeline from a card on the board. Try “View source” below to check what happened at each step.')+'</p>'+
   '<ol class="story-list">'+rows+'</ol>'+
   '<h3>'+tr('2　试试换挡反馈','2. Try effort feedback')+'</h3><p>'+tr('这次用的是 high。点一下你的感受，看看下次建议怎么变。','This example used high effort. Choose how it felt to see the suggestion for next time.')+'</p>'+
   '<div class="guide-options" role="group" aria-label="'+tr('模拟档位反馈','Sample effort feedback')+'">'+voteButtons().map(([k,v])=>button('vote',v,'data-vote="'+k+'"')).join('')+
   button('reset',tr('重置','Reset'))+'</div><div data-demo-result aria-live="polite"></div>'+
   '<h3>'+tr('3　看换挡轨迹','3. Read shift history')+'</h3><p>'+tr('在「模型复盘」或卡片详情里点折线，查看当轮任务。每次换模型或档位都另起一段。你可以在新阶段标记额度限制、任务难度或其他原因。','Select a point in Model review or card details to inspect a turn. A new model or effort level starts a stage. Optionally mark quota, task difficulty or another reason.')+'</p>'+
   '<p>'+tr('演示不会保存反馈或切换模型。实际使用时，可在「Token 管家 → 逐轮记录」查看逐轮依据和用量。','This example never saves feedback or changes your model. Open Token manager → By turn for evidence and usage details.')+'</p>';
 }
 function community(){
  return '<p>'+tr('欢迎提需求、报告问题或提交 PR。尤其欢迎一起完善 Claude Code、Cursor、Antigravity 和 Gemini CLI 的接入。','Feature requests, bug reports and pull requests are welcome. We’d especially like help integrating Claude Code, Cursor, Antigravity and Gemini CLI.')+'</p>'+
   '<div class="guide-options" role="group" aria-label="'+tr('留言类型','Feedback type')+'">'+drafts().map(([title],i)=>button('kind',title,'data-kind="'+i+'"')).join('')+'</div>'+
   '<label>'+tr('留言草稿','Draft')+'<textarea class="ah-input" rows="7" spellcheck="false" data-draft></textarea></label>'+
   '<p>'+tr('请删去密钥、私人对话和本机路径。草稿仅在当前页面保留，复制后由你决定是否发送。','Remove keys, private chats and local paths. Your draft stays on this page. Copy it and choose whether to share it.')+'</p>'+
   '<div class="ah-cta">'+button('copy',tr('复制草稿','Copy draft'))+'<span data-guide-link></span><span role="status"></span></div>'+
   (link(0)?'':'<p>'+tr('请到 Agent Kanban 的 GitHub 仓库提交 Issue 或 PR。仅分享虚构案例。','Open an issue or pull request in the Agent Kanban repository on GitHub. Share fictional examples only.')+'</p>');
 }
 let kind=0;
 function choose(index){
  kind=index;
  dialog.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.kind)===kind)));
  dialog.querySelector('[data-draft]').value=draftEdits.get(kind)??drafts()[kind][1];
  dialog.querySelector('[data-guide-link]').innerHTML=link(kind);
  dialog.querySelector('[role=status]').textContent='';
 }
 function open(mode){
  const demo=mode==='demo';
  dialog.innerHTML='<div class="story-top"><h2 id="guide-title">'+(demo?tr('用法演示','Quick tour'):tr('留言合作','Feedback'))+'</h2>'+button('close',tr('关闭','Close'),'autofocus')+'</div>'+
   (demo?example():community());
  if(demo)showDecision('');else choose(kind);
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
 }
 dialog.addEventListener('input',e=>{
  if(!e.target.matches('[data-draft]'))return;
  draftEdits.set(kind,e.target.value);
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
   if(!field.value.trim()){status.textContent=tr('请先填写草稿。','Write a draft first.');field.focus();return}
   try{await navigator.clipboard.writeText(field.value);status.textContent=tr('已复制，尚未发送。','Copied. Nothing was sent.')}
   catch{field.focus();field.select();status.textContent=tr('已选中，请手动复制。','Draft selected. Copy it manually.')}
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
