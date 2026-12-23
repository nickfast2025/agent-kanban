const hubPages=['models','tokens','overview','preferences','multi'];
const hubNames=['模型复盘','逐轮记录','用量监控','意思澄清','多工具'];
const periodKeys=['today','week','month','all'];
const rateName={miss:'省过头了',ok:'刚刚好',less:'还能再省',fail:'未解决'};
const providerNames={claude:'Claude Code',gemini:'Gemini',cursor:'Cursor CLI'};
const hubOps=['hub','period','choosefile','importfile','cancelimport','deleteimport','sync-turns'];
let draftFile=null;
const tmAttr=i=>'data-index="'+i+'"';
const smallButton=(op,label,attrs='')=>'<button type="button" class="cursor-interaction" data-op="'+op+'" '+attrs+'>'+label+'</button>';
const tmSelected=ok=>' aria-pressed="'+ok+'"';
// Reused by the local intent clarification prompt.
const scopePresets={
 '周报整理':['按已完成、风险与阻塞、下周计划整理周报，缺少依据的内容标为待确认','按项目列出本周进展、可核实的结果和下一步','用三到五条要点概括本周成果及待办'],
 'PR刷新':['列出 PR 的新评论、检查结果和合并状态','说明哪些评审意见还需要我处理','确认改动是否已合并，并给出对应的 PR 或提交记录'],
 '维护者跟进':['说明维护者的回复，建议下一步怎么做','说明是否需要联系维护者，以及什么时候跟进','列出还需要我处理的评审意见'],
 '跟进和备份':['说明是否需要联系维护者，并确认本地备份完整','说明维护者的回复，建议下一步怎么做','备份本地改动，并核对文件是否完整'],
 '备份':['备份本地改动，并核对文件是否完整','列出已备份的文件和存放位置','试着恢复备份，确认文件能正常使用'],
 '调试':['复现并修复问题，确认原来的报错不再出现','找出问题原因，给出可复现的步骤','修复问题，并确认相关功能的回归测试通过'],
 '开发':['实现功能，实际走通一次主要操作','做出可以试用的版本，说明怎么操作','完成功能，确认正常和异常情况的测试都通过'],
 '资料整理':['整理出关键结论，附上可核对的出处','把资料按主题分类，合并重复内容','列出已完成的事、待办和下一步'],
 '评测':['用同一组任务对比效果和 Token 用量','列出测试结果和未通过的用例','解释结果差异，说明还有哪些不确定的地方'],
 '方案分析':['比较各个方案，推荐一个并说明理由','列出每个方案的成本、风险和适用场景','给出可执行的步骤，说明如何验证效果'],
 '其他':['给出明确结论，说明下一步怎么做','完成约定的交付物，说明在哪里查看','逐项核对要求，列出已完成和未解决的部分']
};
function scopeSuggestions(c,kind){
 let family=kind;
 if(kind==='PR刷新'&&/维护者|maintainer/i.test(c.task)){
  family=/备份|归档|backup/i.test(c.task+' '+(c.done||''))?'跟进和备份':'维护者跟进';
 }
 const options=Object.hasOwn(scopePresets,family)?scopePresets[family]:scopePresets['其他'];
 if(family==='PR刷新'&&/合并记录|已合并|集成|是否合并|是否已合并/.test(c.task+' '+(c.done||''))){
  return [options[2],options[0],options[1]];
 }
 return options;
}
function freshCost(t){
 if(t.status!=='completed'||[t.input_tokens,t.cached_input_tokens,t.output_tokens].some(v=>!Number.isSafeInteger(v)||v<0)||t.cached_input_tokens>t.input_tokens)return null;
 return t.input_tokens-t.cached_input_tokens+t.output_tokens;
}
const turnText=(a,b)=>'第 '+a+(a===b?'':'–'+b)+' 轮';
function readyTurn(t){
 return !!(t.model?.trim()&&t.model!=='mixed'&&t.effort!=='mixed'&&
   (!('total_tokens' in t)||Number.isSafeInteger(t.total_tokens)&&t.total_tokens>=0)&&freshCost(t)!=null);
}
function latestTurn(rep){
 const t=rep?.timeline.at(-1);
 if(!t)return '';
 const active=t.status==='open';
 const status=active?'未结束':t.status==='aborted'?'已中断':'已结束';
 const amount=active?t.provisional:freshCost(t);
 return '<div class="tm-line"><strong>原对话最新</strong><span class="ah-fill">'+turnText(t.index,t.index)+' · '+status+
  (Number.isSafeInteger(amount)?' · '+(active?'暂计 ':'')+num(amount)+' Token':'')+'</span>'+
  (data.live?smallButton('sync-turns','更新轮次'):'')+'</div>'+
  (active&&data.live?small('此页可见时每 30 秒更新。结束后自动统计用量。'):'');
}
function rangeSummary(c,rep,first,last){
 if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last>rep.turns||last-first>=100){
  return '请选 1 至 100 个连续的已完成轮次。';
 }
 const label=turnText(first,last);
 const rows=rep.timeline.filter(t=>t.index>=first&&t.index<=last).sort((a,b)=>a.index-b.index);
 const complete=rows.length===last-first+1&&new Set(rows.map(t=>t.index)).size===rows.length&&rows.every(readyTurn);
 const parts=complete?rows.map(freshCost):[];
 const addends=parts.length>1&&parts.length<=3?parts.map(num).join(' + ')+' = ':'';
 const total=complete?num(parts.reduce((n,x)=>n+x,0))+' Token':'用量不完整'+(rows.some(t=>t.status==='aborted')?' · 含中断轮次':rows.some(t=>t.status==='open')?' · 尚未结束':'');
 let result=label+' · '+addends+'<b>'+total+'</b>';
 const other=data.board.find(o=>o.key!==c.key&&o.thread===c.thread&&o.turns?.some(n=>n>=first&&n<=last));
 if(other){
  const overlap=other.turns.find(n=>n>=first&&n<=last);
  result+='<span class="tm-warning">第 '+overlap+' 轮也在「'+esc(other.task)+'」里，请核对任务范围。</span>';
 }
 return result;
}
function hubView(){
 const tabs=hubNames.map((label,i)=>smallButton('hub',label,tmAttr(i)+tmSelected(state.view===hubPages[i]))).join('');
 const page=state.view==='tokens'?healthView():state.view==='multi'?multiView():state.view==='models'?modelView():state.view==='preferences'?clarificationView():overview();
 return bar('Token 管家',back())+'<nav class="tm-nav" aria-label="Token 管家功能">'+tabs+'</nav><section class="tm-body">'+page+'</section>';
}
/*LOCAL_ONLY*/
let watchKey='30',watching=true,watchData=null,watchBusy=false,watchError=false;
function monitorBody(){
 const tabs=[['30','近 30 分钟'],['60','近 1 小时'],['day','今天'],['week','近 7 天']].map(([k,l])=>
  '<button type="button" data-watch="'+k+'" aria-pressed="'+(watchKey===k)+'">'+l+'</button>').join('');
 let html=bar('本机用量监控','<button class="ah-action" type="button" data-watch="sync">'+ico('sync')+' 更新</button>')+
 '<div class="tm-range" role="group" aria-label="监控时段">'+tabs+'</div>';
 if(!watching)return html+meta('选择时段，查看本机用量。有读数的其他工具会自动显示。');
 if(watchError)return html+meta('本机统计未完成，请点更新重试。');
 if(!watchData)return html+meta('正在读取本机用量…');
 const {main,sub,ds,start,end}=watchData;
 const showDS=ds?.sessions>0;
 const items=showDS?[main,sub,ds]:[main,sub];
 const line=(label,fn)=>'<tr><th scope="row">'+label+'</th>'+items.map(r=>'<td>'+(r.sessions?num(fn(r)):'—')+'</td>').join('')+'</tr>';
 const total=main.fresh+main.output+sub.fresh+sub.output;
 return html+meta(when(start)+' 至 '+when(end)+' · 本页可见时每分钟更新')+
 '<table><thead><tr><th>Token</th><th>Codex<small>主对话</small></th><th>Codex<small>子智能体</small></th>'+(showDS?'<th>Claude Code<small>DeepSeek 配置</small></th>':'')+'</tr></thead><tbody>'+
 line('未缓存输入',r=>r.fresh)+line('输出',r=>r.output)+line('两项合计',r=>r.fresh+r.output)+line('缓存读取',r=>r.cached)+line('有读数的会话',r=>r.sessions)+'</tbody></table>'+
 '<div class="mt-tip">'+(main.sessions||sub.sessions?'Codex 合计 '+num(total)+' Token':'Codex 未采集到用量')+(showDS?' · Claude Code 合计 '+num(ds.fresh+ds.output)+' Token':'')+'</div>'+
 (items.some(r=>r.partial)?meta('部分日志缺失、计数不全或超出读取上限，以上仅为已核对部分。'):'')+
 meta('按读数发生时间统计，合计不含缓存读取。'+(showDS?'Claude Code 输入含缓存写入。':'')+'横线表示缺少读数。用量不能直接推算账单。');
}
async function monitorRead(){
 const box=el.querySelector('[data-monitor]');
 if(!box||!watching||watchBusy)return;
 const key=watchKey;
 watchBusy=true;
 try{
  const row=await request('local_usage',key);
  if(watchKey===key){watchData=row;watchError=false}
 }catch{watchError=true}
 finally{
  watchBusy=false;
  const active=el.querySelector('[data-monitor]');
  if(active){active.innerHTML=monitorBody();if(key!==watchKey)monitorRead()}
 }
}
if(data.live&&typeof inline!=='undefined'&&!inline){
 el.addEventListener('click',e=>{
  const b=e.target.closest('button[data-watch]');
  if(!b)return;
  watching=true;
  if(b.dataset.watch!=='sync')watchKey=b.dataset.watch;
  watchData=null;watchError=false;
  el.querySelector('[data-monitor]').innerHTML=monitorBody();
  monitorRead();
 });
 setInterval(()=>{if(!document.hidden)monitorRead()},60000);
}
/*END_LOCAL*/
function overview(){
 const key=state.period||'week',p=data.periods[key],reports=Object.values(data.reports);
 const ranges=['今天','本周','本月','全部'].map((s,i)=>smallButton('period',s,tmAttr(i)+tmSelected(periodKeys[i]===key))).join('');
 const dateLabel=reports.length===1&&reports[0].asof?' · 快照 '+when(reports[0].asof):'';
 let view='<section class="ah-card"><div class="tm-line"><strong>Codex 用量 · 已选报告</strong><div class="tm-range" role="group" aria-label="统计时段">'+ranges+'</div></div>';
 if(p?.count){
  const pct=p.fresh?100*p.inputs/p.fresh:0;
  view+='<div class="tm-main">'+num(p.fresh)+' <span class="tm-unit">Token</span></div>'+small(p.threads+' 条对话 · '+p.count+' 个完整轮次'+dateLabel)+
   '<div class="tm-split" aria-hidden="true"><i style="width:'+pct+'%"></i><i style="width:'+(p.fresh?100-pct:0)+'%"></i></div>'+
   '<div class="tm-line"><span class="tm-chip"><i></i>未缓存输入 <b>'+num(p.inputs)+'</b></span><span class="tm-chip"><i></i>输出 <b>'+num(p.output)+'</b></span><span class="tm-right">'+small('另有缓存输入 '+concise(p.cached))+'</span></div>';
 }else view+=empty('该时段没有可核对的完整轮次。可切到「全部」或读取一条对话。');
 view+=meta('仅统计已选报告，按对话和轮次去重。'+(p?.unknown?'另有 '+p.unknown+' 轮缺少时间或完整用量，未计入。':'')+'不代表账单或全部账号用量。')+'</section>';
 /*LOCAL_ONLY*/
 if(!inline&&data.live)view='<section class="ah-card mt-trial" data-monitor>'+monitorBody()+'</section>'+view;
 /*END_LOCAL*/
 if(data.demo)return view;
/*HOST_ONLY*/
 return view+(data.imports.length||draftFile?externalView():btn('choosefile','导入其他工具用量')+'<input type="file" hidden accept=".json,application/json" data-file>');/*END_HOST*/

}
function clarificationView(){
 return data.live?intentBox():meta('打开本机交互版后，输入一句话即可确认任务内容。');
}
function customKindsPanel(){
 if(!data.live)return '';
 const kinds=intentKinds().filter(k=>!reviewKinds.includes(k));
 return '<details class="pref-new"><summary>自定义任务类型'+(kinds.length?' · '+kinds.length:'')+'</summary>'+
  '<form data-new-kind><input class="ah-input" aria-label="新任务类型" placeholder="例如 周报整理" name="kind" required maxlength="24"><button class="ah-action ah-go" type="submit">添加</button></form>'+
  kinds.map(k=>'<div class="tm-line" data-kind-row="'+esc(k)+'"><strong class="ah-fill">'+esc(k)+'</strong>'+btn('pref-remove','移除','ah-link')+'</div>').join('')+'</details>';
}
/*HOST_ONLY*/
function readingBlock(record){
 const fields=[['inputs','输入'],['output','输出'],['cached','缓存读取'],['write','缓存写入'],['thoughts','思考'],['total','来源总计']];
 return record.rows.map(row=>'<div class="tm-caption"><b>'+esc(row.model||'模型未标注')+'</b>　'+fields.filter(([k])=>row[k]!=null).map(([k,label])=>label+' '+num(row[k])).join(' · ')+'</div>').join('');
}
function externalView(){
 const picker=data.live?btn('choosefile','导入用量 JSON')+'<input type="file" hidden accept=".json,application/json" data-file>':small('交互版支持导入');
 let html=bar('外部快照',picker)+btn('multi','按任务记录用量与评价')+
 '<div class="tm-caption">仅导入本机选中的单份 JSON。不同来源的缓存与输出口径各异，快照分开查看。</div>';
 if(draftFile)html+='<div class="tm-panel"><strong>核对来源 · '+esc(providerNames[draftFile.fields.source])+'</strong>'+readingBlock(draftFile.fields)+
 small('只保存来源、模型、用量、导入时间和文件摘要。若来源不符请取消。')+'<div class="ah-cta">'+btn('importfile','确认导入','ah-go')+btn('cancelimport','取消')+'</div></div>';
 html+='<div class="tm-source">'+Object.entries(providerNames).map(([id,name])=>{
  const n=data.imports.filter(r=>r.source===id).length;
  return '<div>'+name+small(n?'已导入 '+n+' 份':'支持 JSON 导入')+'</div>';
 }).join('')+'</div>';
 if(data.imports.length)html+=meta('最近 30 份独立快照 · 时间为导入时间。');
 return html+data.imports.map((r,i)=>'<div class="tm-row"><div class="ah-fill"><strong>'+esc(providerNames[r.source])+'</strong> '+small(when(r.saved))+readingBlock(r)+'</div>'+(data.live?btn('deleteimport','移除','',tmAttr(i)):'')+'</div>').join('');
}
async function chooseUsage(file){
 if(!file||!data.live)return;
 draftFile=null;
 /*LOCAL_ONLY*/
 try{
  if(file.size>8*1024*1024)throw new Error('请选择小于 8 MiB 的单个 JSON 文件。');
  const bytes=await file.arrayBuffer();
  const fields=extractUsage(JSON.parse(new TextDecoder().decode(bytes)));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  draftFile={key:Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join(''),fields};
  notice('请核对用量和来源，确认后才会写入。');
 }catch(e){notice(e instanceof SyntaxError?'无法解析 JSON，请使用单条完整结果。':e.message||'无法读取所选文件。')}
 render();
 /*END_LOCAL*/
}
/*END_HOST*/
function hubChange(t){
/*HOST_ONLY*/
 if(t.matches('[data-file]')){chooseUsage(t.files[0]);return true}
/*END_HOST*/
 return false;
}
const renderHub=()=>{render();remember()};
async function hubAction(op,b,i){
 /*LOCAL_ONLY*/
 if(op==='sync-turns'){await syncTurns();return}
 /*END_LOCAL*/
 if(op==='hub'){
  state.view=hubPages[i];
  if(state.view==='models')resetReview();
  if(state.view!=='multi')delete state.seed;
 }else if(op==='period'){
  state.period=periodKeys[i];
 /*HOST_ONLY*/
}else if(op==='choosefile'){
  el.querySelector('[data-file]').click();return;
 }else if(op==='cancelimport'){
  draftFile=null;
 }else if(op==='importfile'&&draftFile){
  if(!await write('import',draftFile.key,draftFile.fields))return;
  draftFile=null;
 }else if(op==='deleteimport'){
  if(!window.confirm('移除此条已导入的计数快照？不会修改原始文件。'))return;
  if(!await write('remove_import',data.imports[i].key))return;/*END_HOST*/

 }
 renderHub();
}
