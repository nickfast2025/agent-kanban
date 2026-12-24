const el=document.getElementById('ah-workbench-02');
const ui=key=>el.querySelector('.ah-'+key);
const paths={all:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',current:'M21 12a9 9 0 1 1-9-9 M16 4l1 .5 M20 8l.4 1 M12 8v5l3 2',pause:'M5 3h14 M5 21h14 M7 3v5l9 8v5 M17 3v5l-9 8v5',done:'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0 M8 12l3 3 5-6',right:'M9 5l7 7-7 7',left:'M15 5l-7 7 7 7',go:'M4 12h15m-6-6 6 6-6 6',history:'M3 5v5h5 M3.5 10a9 9 0 1 1 2 8 M12 7v5l3 2',pass:'M3 7h17l-4-4 M21 17H4l4 4',book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1V20',settings:'M3 7h5m4 0h9M3 17h10m4 0h4M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0'};
const ico=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
paths.find='M17 17l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0';
paths.chart='M4 19v-5m7 5V5m7 14V9';
paths.msg='M4 4h16v13H9l-5 4z M8 9h8m-8 4h5';
const inline=/*AH_MODE*/false;
let data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('<!--AH_DATA-->'),c=>c.charCodeAt(0))));
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const num=v=>v==null?tr('未知','Unknown'):Number(v).toLocaleString(isEnglish()?'en-US':'zh-CN');
const when=x=>{const d=new Date(typeof x==='number'?x*1000:x);if(!x||isNaN(+d))return tr('时间未知','Unknown time');return d.toLocaleString(isEnglish()?'en-US':'zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})};
const labels=['看板事项','进行中','待处理','已完成'],states=['all','active','waiting','done'];
const menu=['工作台','找对话','工作历史','Token 管家','设置'];
const blank={view:'home',filter:0,detail:-1,page:0,term:'',card:-1,report:''};
let state={...blank};
let items=data.items, busy=false;
paths.sync='M20 10a8 8 0 0 0-14-4l-2 3m0-6v6h6 M4 14a8 8 0 0 0 14 4l2-3m0 6v-6h-6';
paths.spark='M10 3l2.4 6.6L19 12l-6.6 2.4L10 21l-2.4-6.6L1 12l6.6-2.4L10 3M20 2v6m-3-3h6';
const btn=(op,text,cls='',extra='')=>'<button type="button" class="ah-action cursor-interaction '+cls+'" data-op="'+op+'" '+extra+'>'+text+'</button>';
const small=s=>'<span class="ah-small">'+esc(s)+'</span>';
const info=(key,value)=>'<div class="ah-keyrow"><span>'+esc(key)+'</span><div>'+esc(value)+'</div></div>';
const empty=text=>'<div class="ah-empty">'+esc(text)+'</div>';
const meta=t=>'<div class="ah-footnote">'+esc(t)+'</div>';
const warning=t=>'<div class="ah-alert">'+esc(t)+'</div>';
const bar=(title,end='')=>'<div class="ah-strip"><h2>'+esc(title)+'</h2>'+end+'</div>';
const back=()=>btn('back',ico('left')+tr(' 返回',' Back'));
const byState=v=>states.indexOf(v);
const pill=(v,label)=>'<span class="ah-status s'+(v==='unknown'?2:byState(v))+'"><i></i>'+(label||labels[byState(v)]||tr('待核对','To check'))+'</span>';
const cardPill=c=>pill(c.state,c.kind==='project'&&!c.edited&&c.draft?.hold ?tr('暂缓','Paused'):'');
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const intro=()=>data.warnings.map(s=>warning(uiText(s))).join('');
function pager(n,size){
 const pages=Math.max(1,Math.ceil(n/size));state.page=Math.min(state.page,pages-1);
 if(pages===1)return '';
 return '<div class="ah-pager"><span>'+(state.page+1)+' / '+pages+'</span>'+btn('prev',ico('left'),'','aria-label="'+tr('上一页','Previous page')+'" '+(state.page===0?'disabled':''))+btn('next',ico('right'),'','aria-label="'+tr('下一页','Next page')+'" '+(state.page+1===pages?'disabled':''))+'</div>';
}
function route(id,label){
 if(data.demo)return id?btn('sample-chat',tr('示例对话 ','Example chat ')+ico('go'),'','data-chat="'+esc(id)+'"'):'';
 if(!uuid(id))return '';
 /*LOCAL_ONLY*/
/*HOST_ONLY*/
 if(!inline)return '<a class="ah-action" href="codex://threads/'+id+'">'+esc(label)+ico('go')+'</a>';
/*END_HOST*/
 /*END_LOCAL*/
 return btn('chat',esc(label)+ico('go'),'','data-chat="'+id+'"');
}
const shortName=t=>t.id==='agent-kanban'?'Agent Kanban':t.id;
const checkText=rep=>!rep?'':({changed:rep.changes.length+tr(' 项变化',' changes'),matched_checked_items:tr('已核对项一致','Checks match'),unavailable:tr('目录不可用','Directory unavailable'),unverified:tr('待核对','To check')})[rep.result]||tr('待核对','To check');
const cardState=c=>c.state==='unknown'?'waiting':c.state;
const concise=n=>n==null?tr('未知','Unknown'):isEnglish()?new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(n):n>=100000?Number((n/10000).toFixed(1)).toLocaleString(isEnglish()?'en-US':'zh-CN')+' 万':num(n);
const currentCard=()=>data.board[state.card];
const origin=c=>uiText(c.edited?'手动修订':c.kind==='project'?'项目草稿':c.kind==='pin'?(c.source==='手动便签'?'手动便签':'自动草稿'):c.kind==='topic'?'专题复盘':'手动断点');
const chatbtn=(op,r,label,cls='')=>btn(op,label,cls,'data-chat="'+r.id+'"');
const reportBtn=(id,label,cls='')=>chatbtn('report',{id},label,cls);
