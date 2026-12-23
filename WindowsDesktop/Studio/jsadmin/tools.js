import {dialog,el,toast} from './core/dom.js';
import {send} from './core/bridge.js';
import {store,applyPrefs} from './core/state.js';
import {compare} from './compare.js';
const cache=new Map(),date=()=>new Date().toLocaleString();
const L=(th,en)=>document.documentElement.lang==='en'?en:th;
const btn=(label,action)=>el('button',{type:'button',onclick:async e=>{
 const b=e.currentTarget;b.disabled=true;
 try{await action()}catch(err){alert(err.message)}finally{b.disabled=false}
}},label);
export function library(scope){
 if(!cache.has(scope)){
   const lib={scope};
   lib.ready=send('library',{scope}).then(text=>lib.data={drafts:[],history:[],snippets:[],changes:[],...JSON.parse(text)}).catch(e=>toast(e.message,true));
   cache.set(scope,lib);
 }
 return cache.get(scope);
}
async function persist(lib){
 lib.queue=(lib.queue||Promise.resolve()).then(async()=>{
   const payload=JSON.stringify(lib.data);
   await send('library',{scope:lib.scope,payload});
 }).catch(e=>toast(e.message,true));
 return lib.queue;
}
const sensitive=sql=>/password|identified\s+(by|with)|secret|token|credential|private\s+key|pwd\s*=/i.test(sql);
export async function recordSql(s,t,sql,history){
 clearTimeout(t.timer);
 const lib=s.lib,d=await lib.ready;
 if(!d)return;
 const item={id:t.id,name:t.title,sql,time:date()};
 d.drafts=d.drafts.filter(x=>x.id!==t.id);
 if(sql.trim()&&!sensitive(sql)&&sql.length<=60000){
   d.drafts.unshift(item);d.drafts.length=Math.min(d.drafts.length,20);
   if(history)d.history=[item,...d.history.filter(x=>x.sql!==sql)].slice(0,100);
   while(JSON.stringify(d.history).length>1800000)d.history.pop();
 }else if(history&&sql.trim())toast(L('ข้ามการเก็บ SQL ที่ยาวหรืออาจมีความลับ','Long or sensitive SQL skipped'));
 if(history||sensitive(sql)||!t.lastSave||Date.now()-t.lastSave>1200){
   t.lastSave=Date.now();await persist(lib)
 }else t.timer=setTimeout(()=>persist(lib),180);
}
export async function logChange(s,event){
 const data=await s.lib.ready;if(!data)return;
 data.changes.unshift({time:date(),sql:event});data.changes=data.changes.slice(0,500);await persist(s.lib);
}
let last=Date.now(),lockAfter=0,pin,locked=false;
export function activity(){if(!locked)last=Date.now()}
for(const event of ['pointerdown','pointermove','keydown','wheel'])document.addEventListener(event,activity,true);
async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).join('.')}
function lock(){
 if(!pin||locked)return;
 locked=true;
 const pass=el('input',{type:'password',autocomplete:'off',placeholder:'PIN'}),msg=el('p');
 const unlock=btn(L('ปลดล็อก','Unlock'),async()=>{
   if(await digest(pass.value)===pin){d.close();d.remove();locked=false;activity()}
   else{pass.value='';msg.textContent='Invalid PIN';await new Promise(r=>setTimeout(r,1500));pass.focus()}
 });
 pass.onkeydown=e=>{if(e.key==='Enter')unlock.click()};
 const d=el('dialog',{class:'dlg locked',oncancel:e=>e.preventDefault()},el('h2',{},'DB Studio · Locked'),pass,unlock,msg);
 document.body.append(d);d.showModal();pass.focus();
}
setInterval(()=>{if(lockAfter&&Date.now()-last>=lockAfter)lock()},1000);
function settings(){
 const line=(label,...controls)=>el('label',{class:'pref'},label,el('div',{},controls));
 const choose=(key,choices,def)=>el('select',{value:store.get(key,def),onchange:e=>{store.set(key,e.target.value);applyPrefs()}},choices.map(x=>el('option',{value:x},x)));
 const accent=el('input',{type:'color',value:store.get('accentColor','#007aff')||'#007aff',oninput:e=>{store.set('accentColor',e.target.value);applyPrefs()}});
 const pass=el('input',{type:'password',placeholder:'PIN · 6+ digits',autocomplete:'new-password',size:14});
 const minutes=el('select',{value:lockAfter/60000||5},[1,5,10,15,30,60].map(x=>el('option',{value:x},x+' min')));
 const status=el('p',{class:'muted'},lockAfter?lockAfter/60000+' min':'Off');
 return [line('Accent',accent,btn('Reset',()=>{store.set('accentColor','');applyPrefs()})),
 line('SQL Editor',choose('codeFace',['Consolas','Cascadia Mono','Courier New','Lucida Console','monospace'],'Consolas'),choose('codeSize',[12,13,14,15,16,18,20,22,24],'14')),
 line('Language · '+L('เปิดแท็บใหม่เพื่อใช้','Reopen tabs to apply'),choose('lang',['th','en'],'th')),
 el('h3',{},L('ล็อกอัตโนมัติในรอบนี้','Idle lock for this session')),line('PIN',minutes,pass),
 el('div',{class:'bar'},btn('Set PIN',async()=>{
   if(pin&&await digest(pass.value)!==pin)throw Error('Enter current PIN or disable first');
   if(!/^\d{6,}$/.test(pass.value))throw Error('PIN · 6+ digits');
   pin=await digest(pass.value);lockAfter=Number(minutes.value)*60000;pass.value='';status.textContent=minutes.value+' min';
 }),btn('Lock',()=>{if(!pin)throw Error('Set PIN first');lock()}),btn('Off',async()=>{
   if(pin&&await digest(pass.value)!==pin)throw Error('Enter PIN');
   pin='';pass.value='';lockAfter=0;status.textContent='Off';
 }),status)];
}
function profiles(){
 const fields='name engine transport host port user database pipe tls verify environment readOnly windows sshHost sshPort sshUser sshAuth sshExe sshTimeout queryTimeout ping autoReconnect unicode fullStatus color'.split(' ');
 const clean=p=>Object.fromEntries(fields.filter(k=>Object.hasOwn(p,k)&&['string','boolean','number'].includes(typeof p[k])).map(k=>[k,p[k]]));
 const ui=window.profilesUI;
 return [el('p',{},L('ส่งออกชื่อเซิร์ฟเวอร์ ผู้ใช้ และการตั้งค่าพื้นฐานเป็น JSON ไม่รวมรหัสผ่าน คีย์ และสคริปต์','Exports server and user names plus basic settings. No passwords, keys or scripts.')),
 el('div',{class:'bar'},btn('Export JSON',async()=>{if(await send('profileExport',{payload:JSON.stringify(ui.profiles.map(clean),null,2)}))alert('Exported')}),
 btn('Import JSON',async()=>{
 const text=await send('profileImport',{});if(!text)return;
 const list=JSON.parse(text);if(!Array.isArray(list)||!list.length||list.length>500)throw Error('Invalid profiles');
 const items=list.map(p=>{if(typeof p?.name!=='string'||!p.name||!['mysql','postgres','mssql','firebird','sqlite'].includes(p.engine))throw Error('Invalid profile');return {...clean(p),uid:crypto.randomUUID(),remember:false}});
 if(confirm('Import '+items.length+' profiles?')){ui.add(items);alert('Imported')}
 }))];
}
function about(){
 const msg=el('p',{class:'muted'});
 return [el('div',{class:'about-s2r'},el('img',{src:'icon.png',alt:'',width:60,height:60}),el('div',{},el('h2',{},'S2R Labs'), 'DB Studio 1.3.1 · Windows x64')),
 el('h3',{},'Changelog'),el('p',{},'1.3.1   ·   Faster table and database switching, shared metadata, manual refresh'),el('p',{},'1.3.0   ·   SQL Library, Stop Query, Read Only, Undo / Redo, Backup & Restore'),
 el('p',{},'1.2.0   ·   Multiple servers, tabs, spreadsheet paste, transactions'),
 el('p',{},'1.1   ·   SSH, TLS, themes, S2R Labs'),
 el('div',{class:'bar'},btn('Check local MSI',async()=>{const v=await send('updateCheck',{});if(v)msg.textContent=v}),
 btn('Export diagnostics',async()=>{const payload=JSON.stringify({app:'DB Studio',version:'1.3.1',platform:'Windows x64',utc:new Date().toISOString(),errors:issues},null,2);if(confirm(payload))await send('report',{payload})})),msg];
}
const issues=[];
window.recordIssue=()=>{issues.unshift({utc:new Date().toISOString(),code:'UI_ERROR'});issues.length=Math.min(issues.length,20)};
window.addEventListener('error',window.recordIssue);window.addEventListener('unhandledrejection',window.recordIssue);
export function toolbox(s,servers){
 const body=el('div',{class:'lab-body'}),rail=el('div',{class:'lab-rail'});
 const dlg=dialog('DB Studio   /   '+(s?.name||'S2R Labs'),el('div',{class:'lab'},rail,body),[],true);
 dlg.classList.add('toolbox');
 let token=0;
 function page(label,render){
  const b=btn(label,async()=>{
   const id=++token;
   Array.from(rail.children).forEach(x=>x.classList.toggle('chosen',x===b));
   const content=await render();
   if(id===token)body.replaceChildren(...content)
  });rail.append(b);
 }
 if(s){
  for(const [key,label] of Object.entries({drafts:L('ร่าง SQL','SQL Drafts'),history:'SQL History',snippets:'Snippets',changes:L('ประวัติการแก้ไข','Changes')})){
   page(label,async()=>{
    const data=await s.lib.ready;if(!data)throw Error('Library unavailable');
    const editor=s.current.frame.contentDocument?.querySelector('textarea.sql');
    const search=el('input',{type:'search',placeholder:'Search…',oninput:draw}),list=el('div',{class:'lab-list'});
    function draw(){
     list.replaceChildren(...data[key].filter(x=>(x.name+' '+x.sql).toLowerCase().includes(search.value.toLowerCase())).map(x=>{
      const row=el('article',{},el('small',{},[x.name,x.time].filter(Boolean).join('  ·  ')),el('pre',{},x.sql));
      if(key!=='changes'){
       row.append(btn('Open',()=>{
        if(!editor?.isConnected)throw Error('Open a SQL tab first');
        if(editor.value&&!confirm('Replace current editor text?'))return;
        editor.value=x.sql;editor.dispatchEvent(new editor.ownerDocument.defaultView.Event('input',{bubbles:true}));dlg.close();editor.focus()
       }),btn('×',()=>{data[key]=data[key].filter(v=>v!==x);persist(s.lib);draw()}))
      }
      return row;
     }));
     if(!list.childNodes.length)list.append(el('p',{class:'muted'},L('ยังไม่มีรายการ','No entries')));
    }
    draw();
    const add=btn('+ Snippet',()=>{
     if(!editor?.value||sensitive(editor.value)||editor.value.length>60000)throw Error('Open a SQL tab · max 60,000 characters · no credentials');
     const name=prompt('Snippet name');if(!name)return;if(name.length>120)throw Error('Max 120 characters');
     if(JSON.stringify(data.snippets).length>900000)throw Error('Snippet storage full');
     data.snippets.unshift({name,sql:editor.value,time:date()});persist(s.lib);draw()
    });
    return [el('div',{class:'bar'},search,key==='snippets'?add:null),list]
   })
  }
  if(['mysql','sqlite'].includes(s.engine))page('Backup / Restore',()=>{
   const db=s.current.frame.contentWindow.tabDB?.()||s.database;
   const run=async op=>{
    if(s.busy||s.tx)throw Error('Wait for queries and Commit / Rollback first');
    if(!db&&s.engine==='mysql')throw Error('Select a database');
    if(op==='restore'&&s.readOnly)throw Error('Read Only');
    s.busy++;s.transitioning=true;
    try{if(await send(op,{db},s.token)){if(op==='restore')s.invalidate();logChange(s,op);alert(op+' · OK');if(op==='restore')dlg.close()}}
    finally{s.busy--;s.transitioning=false}
   };
   return [el('h3',{},s.name+' · '+(db||s.engine)),el('p',{},s.engine==='mysql'?L('เฉพาะออบเจ็กต์ที่มองเห็น กู้คืนไปยังฐานว่างชื่อเดิม ใช้เฉพาะไฟล์ที่เชื่อถือได้','Visible objects only. Restore to an empty database of the same name. Use trusted files only.'):'SQLite · main'),
    el('p',{},L('ไฟล์สำรองไม่ได้เข้ารหัส เก็บในที่ปลอดภัย','Store unencrypted backups securely.')),el('div',{class:'bar'},btn('Backup',()=>run('backup')),btn('Restore',()=>run('restore')))]
  });
  if(s.engine==='mysql')page('Compare',()=>compare(s,servers,btn));
 }
 page(L('การตั้งค่า','Preferences'),settings);page('Profiles',profiles);page('About · Updates',about);
 rail.firstChild.click();
}
