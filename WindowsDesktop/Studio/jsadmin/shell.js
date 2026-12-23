import {Catalog,changesCatalog,changesRows} from './core/catalog.js';
const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {toolbox,library,recordSql,logChange,activity} from './tools.js';
import {el,icon,toast} from './core/dom.js';
import {send} from './core/bridge.js';


const servers=[];
let active=null,serial=0;
const button=(title,click,...children)=>el('button',{type:'button',title,'aria-label':title,onclick:click},...children);
const serverList=el('div',{class:'server-list'});
const tabs=el('div',{class:'work-tabs'});
const summary=el('span',{class:'tx-state',role:'status'});
const start=button(localText('เริ่มธุรกรรม',"Begin transaction"),()=>transition('begin'),'Begin');
const commit=button(localText('ยืนยันการเปลี่ยนแปลง',"Commit changes"),()=>transition('commit'),'Commit');
const rollback=button(localText('ยกเลิกการเปลี่ยนแปลง',"Roll back changes"),()=>transition('rollback'),'Rollback');
const add=button(localText('เปิดอีกเซิร์ฟเวอร์',"Open another server"),()=>select(null),icon('plus',14),' Server');
const disconnectButton=button(localText('ตัดการเชื่อมต่อเซิร์ฟเวอร์ปัจจุบัน','Disconnect current server'),()=>active&&disconnect(active),'Disconnect');
const addSQL=button(localText('เปิดแท็บ SQL (Ctrl+T)',"Open SQL tab (Ctrl+T)"),()=>newSql(active),icon('plus',14),' SQL');
const stop=button('Stop Query · current server',async()=>{
 const s=active;
 try{if(await send('cancel',{},s.token))toast(s.name+' · Stop requested');else toast('No active SQL')}catch(e){toast(e.message,true)}
},'■ Stop');
const undo=button('Undo',()=>reverse(active,'undo'),'↶');
const redo=button('Redo',()=>reverse(active,'redo'),'↷');
const side=button('Sidebar',()=>active?.current.frame.contentWindow.toggleSidebar?.(),icon('server'));
export function showTools(){toolbox(active,servers)}
const tools=el('div',{class:'document-strip'},tabs,addSQL,side,undo,redo,stop,summary,start,commit,rollback);
const stage=el('section',{id:'stage'});
const head=el('div',{class:'server-strip'},el('div',{class:'studio-wordmark'},el('img',{src:'icon.png',width:24,height:24}),'DB Studio'),serverList,disconnectButton,add,button('Tools · S2R Labs',showTools,icon('gear'),'Tools'));
document.body.prepend(head,tools,stage);
function transactionUI(){
 if(!active)return;
 const s=active;
 stop.disabled=!s.queries;undo.disabled=!!s.busy||!s.undo.length;redo.disabled=!!s.busy||!s.redo.length;
 summary.textContent=s.readOnly?'Read Only':s.tx?localText('รอ Commit',"Pending"):'Auto';
 summary.title=s.name+' · '+(s.tx?localText('ทุกแท็บใช้ธุรกรรมเดียวกัน',"All tabs share this transaction"):localText('คำสั่ง SQL บันทึกทันที กด Begin เพื่อเริ่มธุรกรรม',"SQL is committed immediately. Select Begin for a transaction."));
 start.hidden=s.tx;commit.disabled=rollback.disabled=!s.tx||!!s.busy;
 start.disabled=s.readOnly||!!s.busy;
 tools.classList.toggle('in-tx',s.tx);
}
function draw(){
 const open=servers.length>0;
 document.body.classList.toggle('has-servers',open);
 document.body.classList.toggle('working',!!active);
 disconnectButton.hidden=!active;
 head.hidden=!open;tools.hidden=stage.hidden=!active;
 document.querySelector('#connections').hidden=!!active;
 serverList.replaceChildren(...servers.map(s=>{
  const name=button(s.name,()=>select(s),el('i',{class:s.environment}),el('span',{},s.name+(s.environment==='prod'?' · PROD':s.environment==='test'?' · TEST':'')));
  name.className='session-name';
  return el('div',{class:'server-item'+(s===active?' selected':'')+(s.tx?' pending':''),title:s.name},name,button(localText('ตัดการเชื่อมต่อ ',"Disconnect ")+s.name,()=>disconnect(s),'×'));
 }));
 tabs.replaceChildren(...(active?.tabs||[]).map(t=>el('div',{class:'doc-tab'+(active.current===t?' selected':'')},
  button(t.title,()=>select(t.server,t),icon(t.sql?'sql':'table',14),el('span',{},(t.pin?'★ ':'')+t.title+(t.dirty?' •':''))),
  button(localText('ปิดแท็บ',"Close tab"),()=>closeTab(t),'×'))));
 let moving;
 Array.from(tabs.children).forEach((node,i)=>{
  const t=active.tabs[i];node.draggable=true;node.title='Right click to pin · Middle click to close';
  node.oncontextmenu=e=>{e.preventDefault();t.pin=!t.pin;active.tabs.sort((a,b)=>Number(!!b.pin)-Number(!!a.pin));draw()};
  node.onauxclick=e=>{if(e.button===1&&!t.pin)closeTab(t)};
  node.ondragstart=e=>{moving=t;e.dataTransfer.setData('text/plain',t.title)};
  node.ondragover=e=>e.preventDefault();
  node.ondrop=e=>{e.preventDefault();if(moving&&!!moving.pin===!!t.pin){const a=active.tabs;a.splice(a.indexOf(moving),1);a.splice(i,0,moving);draw()}};
 });
 transactionUI();
 for(const s of servers)for(const t of s.tabs)t.frame.hidden=active?.current!==t;
 for(const list of [tabs,serverList])list.querySelector('.selected')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
// Keep the previous pane painted but non-interactive while a new pane starts.
let backdrop=null;
function finishOpen(t){
 if(!t)return;
 t.ready=true;clearTimeout(t.startTimer);t.frame.classList.remove('starting');
 if(active?.current===t)endPreview();
}
function endPreview(){
 if(backdrop){backdrop.classList.remove('last-pane');backdrop.inert=false;backdrop=null}
 stage.classList.remove('switching');
}
function resume(t){
 const win=t.frame.contentWindow;
 if(!t.ready||!win?.resumePane)return;
 const reason=t.stale;
 t.stale=null;
 win.resumePane(reason);
}
function select(s,t=s?.current){
 const previous=active?.current;
 if(previous===t&&active===s){draw();return}
 const visible=backdrop||previous?.frame;
 endPreview();
 if(t&&!t.ready){
   if(previous?.server===s&&visible?.isConnected&&visible!==t.frame){
     backdrop=visible;backdrop.classList.add('last-pane');backdrop.inert=true;
   }
   stage.classList.add('switching');
 }
 active=s;
 if(s)s.current=t;
 draw();
 if(t){resume(t);t.frame.contentWindow?.focus()}
}
function create(s,options){
 const t={id:crypto.randomUUID(),...options,server:s,frame:el('iframe',{title:options.title,src:'/index.html',class:'studio-pane'})};
 t.side=s.current?.frame.contentWindow?.sidebarState?.();
 t.frame.classList.add('starting');
 t.startTimer=setTimeout(()=>finishOpen(t),850);
 s.tabs.push(t);stage.append(t.frame);select(s,t);
}
function newSql(s){
 if(!s)return;
 const current=s.current;
 create(s,{title:'SQL '+(++s.sequence),sql:true,context:current?.table||current?.context,db:current?.frame.contentWindow?.tabDB?.()||current?.db||s.database});
}
function closeTab(t){
 const s=t.server;
 if(t.pin&&!confirm('Close pinned tab?'))return;
 if(s.tabs.length===1)return disconnect(s);
 if(t.pending)return toast(localText('รอให้คำสั่งในแท็บนี้เสร็จก่อน',"Wait for this tab to finish"),true);
 if((t.dirty||t.frame.contentDocument?.querySelector('dialog[open],.cell-editable input'))&&!confirm(localText('ปิดแท็บ SQL นี้หรือไม่?',"Close this SQL tab?")))return;
 const index=s.tabs.indexOf(t);s.tabs.splice(index,1);clearTimeout(t.startTimer);t.frame.remove();
 select(s,t===s.current?s.tabs[Math.max(index-1,0)]:s.current);
}
async function disconnect(s){
 if(s.busy||s.closing)return toast(localText('รอให้คำสั่งเสร็จก่อน',"Wait for pending commands"),true);
 if(!confirm(localText('ตัดการเชื่อมต่อและปิดทุกแท็บของ ',"Disconnect and close all tabs for ")+s.name+localText(' หรือไม่?',"?")+(s.tx?localText('\nธุรกรรมที่ยังไม่ Commit จะถูก Rollback',"\nPending transactions will be rolled back."):'')))return;
 s.closing=true;
 try{
  await send('disconnect',{discard:true},s.token);
  clearInterval(s.timer);s.tabs.forEach(t=>{clearTimeout(t.startTimer);t.frame.remove()});
  servers.splice(servers.indexOf(s),1);
  if(!servers.some(other=>other.profileId===s.profileId))s.onDisconnect?.(s.profileId);
  select(s===active?servers.at(-1)||null:active);
 }catch(e){s.closing=false;toast(e.message,true)}
}
async function transition(action){
 const s=active;
 if(!s||s.busy||s.readOnly)return;
 const unfinished=s.tabs.find(t=>t.frame.contentDocument?.querySelector('dialog[open],.cell-editable input'));
 if(unfinished){select(s,unfinished);toast(localText('ปิดหน้าต่างแก้ไขหรือยืนยันค่าในเซลล์ก่อน',"Finish editing the cell or close the dialog first."),true);return}
 if(action!=='begin'&&!confirm(action.toUpperCase()+localText(' ทุกแท็บบน '," all tabs on ")+s.name+' ('+s.tabs.length+localText(' แท็บ)?'," tabs)?")))return;
 s.busy++;s.transitioning=true;transactionUI();
 try{
  s.tx=await send('transaction',{action},s.token);
  logChange(s,action);s.undo=[];s.redo=[];
  s.transitioning=false;
  if(action!=='begin')syncViews(s,action);
  toast(s.name+' · '+action.toUpperCase());
 }catch(e){toast(e.message,true)}
 finally{s.transitioning=false;s.busy--;draw()}
}
function syncViews(s,reason,except=null){
 for(const tab of s.tabs){
   if(tab===except)continue;
   tab.stale=reason;
   if(!except&&tab===active?.current)resume(tab);
 }
}
async function request(t,op,b){
 const s=t.server;
 if(s.closing||!s.tabs.includes(t))throw Error(localText('ปิดแท็บแล้ว',"Tab closed"));
 if(s.transitioning)throw Error(localText('กำลังเปลี่ยนสถานะธุรกรรม กรุณารอสักครู่',"Transaction in progress. Please wait."));
 if(!['sql','save','visible','ping','grid','editRow'].includes(op))throw Error(localText('ไม่รองรับการทำงานนี้',"Unsupported operation"));
 const writing=op==='editRow'||op==='grid';if(writing&&s.readOnly)throw Error('Read Only');
 if(op==='sql')s.queries++;
 s.busy++;t.pending=(t.pending||0)+1;transactionUI();
 try{
  if(op==='editRow'){
    if(!s.tx){s.tx=await send('transaction',{action:'begin'},s.token);draw()}
    op='sql';
  }
  const result=await send(op,b,s.token);
  if(op==='grid'){
   syncViews(s,'edit',t);
   s.undo.push(structuredClone(b));if(s.undo.length>100)s.undo.shift();s.redo=[];
   logChange(s,'EDIT · '+b.db+'.'+b.table+' · '+result.count);
  }else if(op==='sql'){
   const ddl=changesCatalog(b.sql);
   if(ddl)s.invalidate(t);
   if(writing||ddl||changesRows(b.sql)){
    syncViews(s,'SQL',t);
    s.undo=[];s.redo=[];logChange(s,'SQL · '+(b.sql.trim().match(/^\w+/)?.[0]||'statement').toUpperCase()+' · '+(result.results[0]?.affectedRows??'—'));
   }
   if(b.userQuery||/^\s*SELECT \* FROM/i.test(b.sql))t.frame.contentWindow.showStats?.(result);
  }
  return result;
 }finally{
  if(op==='sql'&&!writing)s.queries--;
  if(op==='grid'){
    s.tx=await send('transaction',{action:'status'},s.token).catch(()=>true);
    draw();
  }
  s.busy--;t.pending--;transactionUI();
 }
}
export function addServer(p,answer,onDisconnect){
 const existing=new Set(servers.map(v=>v.name));
 let name=p.name;for(let n=2;existing.has(name);n++)name=p.name+' ('+n+')';
 const scope=JSON.stringify([p.engine,p.host,p.port,p.user,p.database,p.sshHost,p.sshPort,p.sshUser,p.pipe]);
 const s={name,scope,profileId:p.uid,onDisconnect,lib:library(scope),queries:0,undo:[],redo:[],readOnly:p.readOnly,environment:p.environment,engine:p.engine,database:p.engine==='mysql'?p.database:'',user:p.user,color:p.color,fullStatus:p.fullStatus,hidePattern:!!p.hidePattern,
 token:answer.token,version:answer.version,uid:++serial,tabs:[],sequence:0,busy:0,tx:false};
 s.catalog=new Catalog();
 s.invalidate=(origin,manual=false)=>{
   s.catalog.clear();
   for(const tab of s.tabs){
     tab.metaDirty=true;
     tab.frame.contentWindow?.resetTree?.();
     if(tab!==origin&&!manual)tab.stale='refresh';
   }
   if(!origin&&active===s)resume(s.current);
 };
 servers.push(s);
 const retry=p.autoReconnect&&p.engine!=='sqlite'&&!(p.transport==='ssh'&&Number(p.localPort));
 monitor(s,answer.ping,retry);
 create(s,{db:s.database,title:p.engine==='mysql'?(p.database||localText('ฐานข้อมูล',"Database")):'SQL '+(++s.sequence),sql:p.engine!=='mysql',home:true});
}
window.attachPane=win=>{
 const t=servers.flatMap(s=>s.tabs).find(t=>t.frame.contentWindow===win);
 if(!t)throw Error(localText('ไม่พบแท็บ',"Tab unavailable"));
 const s=t.server;
 return {
  config:{scope:s.scope,readOnly:s.readOnly,environment:s.environment,name:s.name,engine:s.engine,db:t.db,table:t.table||t.context,view:t.view,search:t.search,statement:t.statement,sql:t.sql,home:t.home,uid:s.uid,
   user:s.user,version:s.version,fullStatus:s.fullStatus,hidePattern:s.hidePattern,color:s.color},
  catalog:(key,load)=>s.catalog.read(key,load),cachedTables:db=>s.catalog.peek(['tables',db,null]),
  invalidate:()=>s.invalidate(t,true),revision:()=>s.catalog.version,
  needsCatalog:()=>!!t.metaDirty,loaded:version=>{if(version===s.catalog.version)t.metaDirty=false},
  side:t.side,ready:()=>{finishOpen(t);if(active?.current===t&&t.stale)resume(t)},
  request:(op,b)=>request(t,op,b),newSql:()=>newSql(s),manager:()=>select(null),close:()=>closeTab(t),
  activity,history:sql=>recordSql(s,t,sql,true),draft:sql=>recordSql(s,t,sql,false),
  changed:(db,table,key,col)=>s.undo.some(b=>b.db===db&&b.table===table&&b.changes.some(c=>Object.hasOwn(c.values,col)&&Object.keys(c.key).every(k=>Object.hasOwn(key,k)&&String(key[k])===String(c.key[k])))),
  manual:()=>s.tx,dirty:val=>{if(t.dirty!==val){t.dirty=val;draw()}},
  table:(db,table,statement,view,search)=>{
    const found=s.tabs.find(v=>v.table===table&&v.db===db);
    if(found){
      select(s,found);
      if(view)found.frame.contentWindow?.openView?.(view,search);
    }else create(s,{db,table,statement,view,search,title:table});
  },
  database:(db,view)=>{
    db=db||'';
    const found=s.tabs.find(v=>!v.sql&&!v.table&&(v.db||'')===db);
    if(found){select(s,found);if(view)found.frame.contentWindow?.openView?.(view)}
    else create(s,{db,view,title:db||localText('ฐานข้อมูล',"Database")});
  }
 };
};

window.addEventListener('keydown',e=>{
 if(active&&e.key==='F5'&&!document.querySelector('dialog[open]')){e.preventDefault();active.current.frame.contentWindow?.refreshPane?.()}
 if(active&&e.ctrlKey&&e.key.toLowerCase()==='t'){e.preventDefault();newSql(active)}
});

function monitor(s,interval,retry){
 if(!interval&&!retry)return;
 s.timer=setInterval(async()=>{
   if(s.busy||s.closing||s.tx||s.checking)return;
   s.checking=true;
   try{
     if(await send('health',{},s.token)||s.busy||s.tx||s.closing)return;
     if(!retry){clearInterval(s.timer);return toast(s.name+' · Offline',true)}
     s.busy++;s.transitioning=true;
     try{await send('reconnect',{},s.token);toast(s.name+' · Reconnected');s.offline=false;s.invalidate()}
     finally{s.busy--;s.transitioning=false;transactionUI()}
   }catch(e){if(!s.offline)toast(s.name+' · '+e.message,true);s.offline=true}
   finally{s.checking=false}
 },1000*(interval||20));
}
async function reverse(s,action){
 const stack=s[action],b=stack.at(-1);
 if(!b||!s.tx||s.busy)return;
 if(s.tabs.some(t=>t.frame.contentDocument?.querySelector('dialog[open],.cell-editable input')))return toast(localText('ปิดหน้าต่างแก้ไขก่อน',"Close the editor first"),true);
 s.busy++;s.transitioning=true;transactionUI();
 try{
  const changes=action==='undo'?b.changes.map(({key,values,original})=>({key,values:original,original:values})):b.changes;
  await send('grid',{...b,changes},s.token);
  s[action==='undo'?'redo':'undo'].push(stack.pop());logChange(s,action);
  s.transitioning=false;
  syncViews(s,action);
  toast(action+' · '+b.table);
 }catch(e){toast(e.message,true)}
 finally{s.transitioning=false;s.busy--;transactionUI()}
}