// No files, shell commands or tool connections in the shared example.
const linked=()=>[];
const reviewKinds=['PR刷新','开发','调试','资料整理','其他'];
function multiChange(){return false}
function multiView(){
 return '<section class="ah-card">'+bar('模拟工具记录',btn('overview','用量监控'))+
  info('Codex',data.recent.length+' 个示例窗口 · '+num(totalsSample().inclusive)+' Token，含缓存')+
  info('Claude Code','一条独立的模拟记录 · 45 分钟前')+
  info('任务','核对移动端发布说明是否遗漏门店切换步骤。')+
  info('未缓存输入','680 Token')+info('输出','220 Token')+info('缓存读取','320 Token')+
  meta('试着切换「用量监控」中的近 30 分钟和近 1 小时。只有时段内有记录的工具才会出现。')+
  meta('离线示例不会启动工具、读取本地日志或发送内容。')+'</section>';
}
