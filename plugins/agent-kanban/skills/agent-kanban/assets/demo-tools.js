// No files, shell commands or tool connections in the shared example.
const linked=()=>[];
const reviewKinds=['PR刷新','开发','调试','资料整理','其他'];
function multiChange(){return false}
function multiView(){
 return '<section class="ah-card">'+bar(tr('模拟工具记录','Sample tool activity'),btn('overview',tr('用量监控','Usage monitor')))+
  info('Codex',data.recent.length+tr(' 个示例窗口 · ',' sample chats · ')+num(totalsSample().inclusive)+tr(' Token，含缓存',' tokens including cache'))+
  info('Claude Code',tr('一条独立的模拟记录 · 45 分钟前','One separate sample · 45 minutes ago'))+
  info(tr('任务','Task'),tr('核对移动端发布说明是否遗漏门店切换步骤。','Check whether the mobile release notes explain how to switch stores.'))+
  info(tr('未缓存输入','Uncached input'),tr('680 Token','680 tokens'))+info(tr('输出','Output'),tr('220 Token','220 tokens'))+info(tr('缓存读取','Cache read'),tr('320 Token','320 tokens'))+
  meta(tr('试着切换「用量监控」中的近 30 分钟和近 1 小时。只有时段内有记录的工具才会出现。','In Usage monitor, switch between the last 30 minutes and the last hour. Only tools with activity in that period appear.'))+
  meta(tr('离线示例不会启动工具、读取本地日志或发送内容。','This offline demo never launches tools, reads local logs or sends data.'))+'</section>';
}
