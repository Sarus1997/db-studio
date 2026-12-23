const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {addServer,showTools} from './shell.js';
import {themePicker} from './components/theme-picker.js';
import {preferences,loadStats,saveStats,record,themeColor} from './core/profile.js';
import {el,icon,toast} from './core/dom.js';
import {store} from './core/state.js';
import {rpc} from './core/api.js';

const drivers={
 mysql:['MySQL / MariaDB',3306,'MySqlConnector'],
 postgres:['PostgreSQL',5432,'Npgsql'],
 mssql:['Microsoft SQL Server',1433,'Microsoft.Data.SqlClient'],
 firebird:['Firebird',3050,'Firebird .NET'],
 sqlite:['SQLite',0,'Microsoft.Data.Sqlite']
};
const $=s=>document.querySelector(s);
const profiles=store.get('connections',[]);
const fields={};
const group=(label,...children)=>el('label',{class:'line'},el('span',{},label),...children);
function input(key,label,props={}){
 const field=fields[key]=el('input',{id:key,autocomplete:'off',...props});
 return group(label,field);
}
function select(key,label,opts){
 const field=fields[key]=el('select',{id:key},Object.entries(opts).map(([v,l])=>el('option',{value:v},l)));
 return group(label,field);
}
const check=(key,label)=>el('label',{class:'check'},fields[key]=el('input',{type:'checkbox',id:key}),label);
function file(key,label){
 const line=input(key,label);
 line.append(el('button',{type:'button',onclick:async()=>{fields[key].value=await rpc(key==='logFile'?'logPath':'pick')||fields[key].value;fields[key].dispatchEvent(new Event('input'))}},localText('เลือกไฟล์',"Choose file")));
 return line;
}
const portProps={type:'number',min:1,max:65535};
const pass={type:'password',autocomplete:'new-password'};
const sidebar=el('div',{class:'saved'});
const notice=el('div',{class:'notice',role:'status','aria-live':'polite'});
const details=el('div',{class:'details'});
const title=el('h1');
const panes=[
 [localText('การเชื่อมต่อ',"Connection"),icon('server',16),[
 input('name',localText('ชื่อโปรไฟล์',"Profile name"),{placeholder:localText('เช่น Production หรือ Local',"e.g. Production or Local")}),
 select('engine',localText('ฐานข้อมูล',"Database"),Object.fromEntries(Object.entries(drivers).map(([k,v])=>[k,v[0]]))),
 select('transport',localText('วิธีเชื่อมต่อ',"Transport"),{tcp:'TCP/IP',ssh:'SSH tunnel',pipe:'Named pipe'}),
 input('host','Host / IP'),input('port','Port',portProps),input('pipe','Pipe'),
 check('windows',localText('ใช้ Windows Authentication',"Windows Authentication")),
 input('user',localText('ชื่อผู้ใช้',"Username")),input('password',localText('รหัสผ่าน',"Password"),pass),
 check('remember',localText('จำการเข้าสู่ระบบและเชื่อมต่อเมื่อเปิดโปรแกรม · Windows Credential Manager','Remember login and reconnect on launch · Windows Credential Manager')),
 file('database','Database'),el('button',{type:'button',class:'tlsLink',onclick:()=>switchTab(3)}),
 el('small',{class:'advice'})]],
 ...preferences(input,select,file,check,details,pass)
];
panes[2][2].unshift(select('environment','Environment',{dev:'Development',test:'Testing',prod:'Production'}),check('readOnly','Read Only'),check('autoReconnect','Auto Reconnect'));
const tabs=panes.map(([label,i],n)=>el('button',{type:'button',onclick:()=>switchTab(n)},i,label));
const sections=panes.map(([,,children])=>el('div',{class:'form-section'},children));
function switchTab(n){tabs.forEach((b,i)=>{b.classList.toggle('active',n===i);sections[i].hidden=n!==i})}
const f=fields;
const show=(k,v)=>{f[k].closest('label').hidden=!v;f[k].disabled=!v};
function sync(){
 const engine=f.engine.value,local=engine==='sqlite',ms=engine==='mssql',my=engine==='mysql',fb=engine==='firebird';
 if(!my&&!ms&&f.transport.value==='pipe'||local)f.transport.value='tcp';
 f.transport.lastChild.disabled=!my&&!ms;
 const ssh=f.transport.value==='ssh',pipe=f.transport.value==='pipe',win=ms&&f.windows.checked;
 f.useSsh.checked=ssh;show('autoReconnect',!local);
 const ssl=!local&&!fb&&!pipe,tls=ssl&&f.tls.checked,cert=tls&&(my||engine==='postgres');
 const key=f.sshAuth.value==='key',agent=f.sshAuth.value==='agent';
 if(!key)f.sshExe.value=agent?'plink':'builtin';
 const plink=f.sshExe.value==='plink';
 tabs[1].hidden=local;tabs[3].hidden=!ssl;
 if(local&&!sections[1].hidden||!ssl&&!sections[3].hidden)switchTab(0);
 for(const k of ['sshAuth','sshHost','sshPort','sshUser','sshTimeout','localPort','manualPin'])show(k,ssh);
 show('sshExe',ssh&&key);
 show('keyFile',ssh&&key);
 show('pin',ssh&&f.manualPin.checked);
 show('sshPassword',ssh&&!plink);
 f.sshPassword.previousSibling.textContent=key?'Passphrase':localText('รหัสผ่าน SSH',"SSH password");
 f.sshPassword.placeholder=key?localText('เว้นว่างได้หากคีย์ไม่มีรหัสผ่าน',"Leave blank for an unencrypted key"):localText('รหัสผ่านของบัญชี SSH',"SSH account password");
 f.keyFile.placeholder=plink?localText('เลือกไฟล์ .ppk',"Select .ppk"):localText('เช่น id_ed25519 หรือ id_rsa',"e.g. id_ed25519 or id_rsa");
 $('.sshOptions').hidden=$('.authHelp').hidden=!ssh;
 $('.sshAdvice').textContent=ssh?localText('ระบุเครื่อง SSH ที่ใช้เป็นทางผ่าน ตั้งค่าโฮสต์ฐานข้อมูลในแท็บการเชื่อมต่อ',"Enter the SSH gateway here and the database host under Connection."):localText('เปิดเพื่อเชื่อมต่อผ่านเซิร์ฟเวอร์ SSH ด้วยรหัสผ่าน ไฟล์คีย์ หรือ Agent',"Enable SSH to use a password, key file or agent.");
 $('.authHelp').textContent=agent?localText('ต้องติดตั้ง PuTTY ใน Program Files และโหลดคีย์ไว้ใน Pageant',"Install PuTTY in Program Files and load the key into Pageant."):key?(plink?localText('ใช้ไฟล์ .ppk ที่ไม่ต้องใส่รหัสผ่าน',"Choose an unencrypted .ppk file."):localText('เลือกไฟล์คีย์ส่วนตัวของ SSH เช่น id_ed25519 ไม่ใช้ไฟล์ .pub',"Choose an SSH private key such as id_ed25519. A .pub file is a public key.")):localText('เลือกจำการเข้าสู่ระบบในแท็บการเชื่อมต่อเพื่อเก็บรหัสผ่านใน Windows Credential Manager',"Enable Remember login under Connection to use Windows Credential Manager.");
 $('.tlsClient').hidden=$('.tlsExtra').hidden=!cert;
 $('.moveKey').hidden=!cert||!f.clientKey.value.trim()||!!f.clientCert.value.trim();
 for(const k of ['clientKey','clientCert','verify','cipher'])show(k,cert);
 show('keyPass',cert&&engine==='postgres');show('clientTime',my||engine==='postgres');
 for(const k of ['fullStatus','unicode','hidePattern','clearAuth'])show(k,my);
 show('extra',my||ms||engine==='postgres');
 $('.clearHelp').hidden=!my||!f.clearAuth.checked;
 $('.paramHelp').hidden=local||fb;
 $('.paramHelp').textContent=my?'Application Name, Keepalive, Connection Timeout, Use Affected Rows, Treat Tiny As Boolean, Cancellation Timeout':ms?'Application Name, Connect Timeout, Packet Size, MultipleActiveResultSets, ApplicationIntent, MultiSubnetFailover':'Application Name, Keepalive, Timeout, Search Path, Timezone, Read Buffer Size';
 $('.cipherHelp').hidden=!cert;
 $('.sslAdvice').textContent=ms?localText('SQL Server ใช้ใบรับรองจาก Windows',"SQL Server uses Windows certificates"):!tls?localText('ปิด TLS อยู่',"TLS disabled"):f.verify.value==='ca'?localText('ตรวจ CA เท่านั้น • ไม่ตรวจว่าชื่อโฮสต์ตรงกับใบรับรอง',"Checks CA only. Hostname verification is off."):localText('ตรวจทั้ง CA และชื่อโฮสต์ • เว้น CA ว่างเพื่อใช้รายการที่เครื่องเชื่อถือ',"Verifies CA and hostname. Leave CA blank for the system trust store.");
 if(cert)$('.sslAdvice').textContent+=localText(' • สำหรับคีย์ id_ed25519 ให้เลือก SSH tunnel → Public Key'," • For id_ed25519 choose SSH tunnel → Public Key");
 $('.tlsLink').hidden=!ssl;
 $('.tlsLink').textContent=(tls?localText('● TLS เปิดอยู่',"● TLS on"):localText('○ TLS ปิดอยู่',"○ TLS off"))+localText('   ·   ตั้งค่า SSL / TLS  ›',"   ·   Configure SSL / TLS  ›");
 for(const k of ['host','transport'])show(k,!local);
 for(const k of ['user','password'])show(k,!local&&!win);
 show('rsa',my&&!pipe&&!f.tls.checked);show('windows',ms);show('compress',my);show('pipe',pipe);show('port',!local&&!pipe);
 show('tls',!local&&!fb&&!pipe);show('ca',cert);
 f.database.nextSibling.hidden=!local;
 f.database.previousSibling.textContent=local?localText('ไฟล์ SQLite',"SQLite file"):fb?localText('ไฟล์ / Alias',"File / Alias"):'Database';
 f.database.placeholder=local?':memory:':fb?localText('Alias หรือพาธบนเซิร์ฟเวอร์',"Server path or alias"):localText('ค่าเริ่มต้นของเซิร์ฟเวอร์',"Server default");
 details.textContent='Driver  /  '+drivers[engine][2];
 $('.advice').textContent=local?localText('ใช้ :memory: เพื่อทดลอง ฐานข้อมูลจะหายเมื่อปิดการเชื่อมต่อ',"Use :memory: for testing. Data is lost on disconnect."):pipe?localText('ใช้ชื่อ pipe ที่ตั้งค่าไว้บนเซิร์ฟเวอร์',"Use the configured server pipe name."):ssh?localText('SSH เข้ารหัสถึงเครื่อง SSH • MySQL และ PostgreSQL ตรวจชื่อ TLS กับ 127.0.0.1',"SSH encrypts to the gateway. MySQL and PostgreSQL check the TLS name against 127.0.0.1."):fb?localText('ใช้ SSH tunnel หากเชื่อมต่อผ่านเครือข่ายภายนอก',"Use SSH for external networks."):f.tls.checked&&f.verify.value==='ca'&&!ms?localText('ตรวจ CA เท่านั้น • ไม่ตรวจชื่อโฮสต์',"Checks CA only. Hostname verification is off."):f.tls.checked?localText('ตรวจสอบชื่อโฮสต์กับใบรับรอง TLS • ตั้งค่า CA ได้ในแท็บ SSL / TLS',"Verifies the TLS hostname. Set CA under SSL / TLS."):localText('ปิด TLS อยู่ ใช้เฉพาะเครือข่ายที่เชื่อถือได้',"TLS is off. Only use trusted networks.");
}
let selected;
// WebView2 may close without firing unload. Keep only non-secret connection fields.
const draftKey='jsadmin.connectionDraft';
const draftFields=['name','engine','transport','host','port','pipe','windows','user','database',
 'sshHost','sshPort','sshUser','sshAuth','sshExe','keyFile','sshTimeout','localPort','manualPin','pin','remember',
 'tls','verify','ca','clientCert','clientKey','environment','readOnly','color'];
function keepDraft(){
 if(selected)return;
 const draft={};
 for(const key of draftFields){
   const node=f[key];
   if(!node.disabled)draft[key]=node.type==='checkbox'?node.checked:node.value;
 }
 try{localStorage.setItem(draftKey,JSON.stringify(draft))}
 catch{status(localText('บันทึกฉบับร่างไม่ได้ โปรดตรวจสอบพื้นที่จัดเก็บ',"Could not store draft. Check local storage."),true)}
}
function clearDraft(){
 try{localStorage.removeItem(draftKey)}catch{}
}

function load(id,draft){
 if(!draft)clearDraft();
 const p=draft||profiles.find(p=>p.uid===id);sections.forEach(s=>s.scrollTop=0); selected=draft?undefined:p?.uid;
 const values={remember:true,environment:'dev',sshAuth:p?.keyFile?'key':p?.sshExe==='plink'?'agent':'password',manualPin:!!p?.pin,engine:'mysql',host:'127.0.0.1',port:3306,pipe:'MySQL',transport:'tcp',tls:true,sshPort:22,sshTimeout:12,sshExe:'builtin',localPort:0,queryTimeout:90,ping:0,unicode:true,fullStatus:true,verify:'full',color:'none',ddl:true,dml:true,...p};
 // Older profiles had a separate, opt-in password checkbox.
 if(p && !draft && p.resumeOnOpen===undefined)values.remember=true;
 for(const [k,node] of Object.entries(f)){
   if(node.type==='checkbox')node.checked=!!values[k];else node.value=values[k]??'';
 }
 $('.sshOptions').open=f.manualPin.checked;
 $('.tlsClient').open=!!(p?.clientKey||p?.clientCert);$('.tlsExtra').open=!!p?.cipher;
 previewSession();loadStats(selected);title.textContent=p?.name||localText('การเชื่อมต่อใหม่',"New connection");
 notice.textContent='';switchTab(0);sync();draw();
}
function read(){
 const p={uid:selected||crypto.randomUUID()};
 for(const [k,node] of Object.entries(f))if(!node.disabled&&k!=='useSsh')
    p[k]=node.type==='checkbox'?node.checked:node.type==='password'?node.value:node.value.trim();
 if(p.sshAuth)p.sshExe=f.sshExe.value;
 if(p.engine==='sqlite')p.transport='tcp';
 if(p.transport!=='ssh')for(const k of ['keyFile','sshHost','sshUser','sshPassword','pin','sshPort'])delete p[k];
 if(p.engine==='sqlite'&&!p.database)p.database=':memory:';
 p.name=p.name||drivers[p.engine][0]+' · '+(p.host||p.database);
 return p;
}
function draw(){
 sidebar.replaceChildren(...profiles.map(p=>el('button',{type:'button',class:p.uid===selected?'selected':'',onclick:()=>load(p.uid)},el('i',{class:'marker',style:'background:'+(themeColor[p.color]||'#91aac7')}),el('div',{},el('b',{},p.name),el('small',{},p.host||p.database)))));
 if(!profiles.length)sidebar.append(el('p',{},localText('ยังไม่มีโปรไฟล์',"No saved profiles"),el('br'),localText('ตั้งค่าด้านขวาแล้วกดบันทึก',"Configure a connection, then save it.")));
 remove.hidden=!selected;
 manager.querySelector('.foot .primary').textContent=localText('บันทึกและเชื่อมต่อ  →','Save & connect  →');
}
function writeProfiles(next){
 try{localStorage.setItem('jsadmin.connections',JSON.stringify(next))}
 catch{throw new Error(localText('บันทึกโปรไฟล์ไม่ได้ โปรดตรวจสอบพื้นที่จัดเก็บ','Could not save profiles. Check local storage.'))}
 profiles.splice(0,profiles.length,...next);
}
function stopRestoring(uid){
 try{writeProfiles(profiles.map(p=>p.uid===uid?{...p,resumeOnOpen:false}:p))}
 catch(e){alert(e.message)}
}
async function persistProfile(p,connected=false){
 const index=profiles.findIndex(x=>x.uid===p.uid);
 const {password,sshPassword,keyPass,...profile}=p;
 const previous=profiles[index];
 const unchanged=previous && Object.keys({...previous,...profile}).every(k=>k==='resumeOnOpen'||previous[k]===profile[k]);
 profile.resumeOnOpen=!!(connected || (unchanged && previous.resumeOnOpen)) && !!p.remember && !(p.engine==='sqlite'&&p.database===':memory:');
 if((p.remember && p.engine!=='sqlite') || (previous?.remember && previous.engine!=='sqlite')){
   await rpc('credentials',p.engine==='sqlite'?{uid:p.uid,remember:false}:p);
 }
 const next=profiles.slice();
 if(index<0)next.push(profile);else next[index]=profile;
 writeProfiles(next);
 selected=profile.uid;
 clearDraft();
 store.set('lastConnection',selected);
 saveStats(selected,index<0);
 title.textContent=profile.name;
 draw();
}
async function save(){
 const p=read();
 if(!validate(p))return;
 manager.inert=true;
 try{
   await rpc('validate',p);
   await persistProfile(p);
   status(localText('บันทึกโปรไฟล์แล้ว','Profile saved'));
 }catch(e){status(e.message,true)}
 finally{manager.inert=false}
}
function status(text,error=false){notice.textContent=text;notice.classList.toggle('bad',error)}
const remove=el('button',{type:'button',class:'remove',onclick:async()=>{
 if(!confirm(localText('ลบโปรไฟล์นี้ออกจากรายการในเครื่อง?',"Delete this local profile?")))return;
 try{if(profiles.find(x=>x.uid===selected)?.remember)await rpc('credentials',{uid:selected,remember:false})}catch(e){return status(e.message,true)}
 try{writeProfiles(profiles.filter(x=>x.uid!==selected))}catch(e){return status(e.message,true)}
 localStorage.removeItem('jsadmin.stats.'+selected);load();
}},localText('ลบโปรไฟล์',"Delete profile"));
function validate(p){
 for(const [name,node] of Object.entries(f))if(!node.disabled&&node.type==='number'&&(!node.validity.valid||node.value==='')){
     switchTab(sections.findIndex(s=>s.contains(node)));if(node.closest('details'))node.closest('details').open=true;node.focus();status(localText('ตรวจสอบค่า ',"Check ")+node.previousSibling.innerText,true);return false;
 }
 if(p.sshAuth==='key'&&(!p.keyFile||/\.pub$/i.test(p.keyFile))){switchTab(1);f.keyFile.focus();status(localText('เลือกไฟล์ Private key ของ SSH เช่น id_ed25519 ไม่ใช้ไฟล์ .pub',"Select a private SSH key such as id_ed25519. A .pub file is a public key."),true);return false}
 if(p.tls&&!!p.clientKey!==!!p.clientCert){
   switchTab(3);$('.tlsClient').open=true;
   (p.clientKey?f.clientCert:f.clientKey).focus();
   status(p.clientKey?localText('TLS ต้องใช้ใบรับรองคู่กับคีย์ หากเป็นคีย์ SSH ให้กด “ใช้คีย์นี้ใน SSH”',"TLS needs a matching certificate. Use the SSH button to move an SSH key."):localText('เลือก TLS private key ที่คู่กับ Client certificate',"Select the private key matching the TLS client certificate."),true);return false
 }
 if(p.transport==='ssh'&&p.manualPin&&!/^(?:SHA256:)?[A-Za-z0-9+/]{43}=?$/i.test(p.pin||'')){switchTab(1);$('.sshOptions').open=true;f.pin.focus();status(localText('ตรวจสอบค่า SHA256 หรือเอาเครื่องหมายถูกออกเพื่อให้แอปอ่านค่าอัตโนมัติ',"Check SHA256 or disable manual entry for automatic detection."),true);return false}
 if(p.extra&&/(?:^|;)\s*(password|pwd|token|access token|key|secret|ssl password)\s*=/i.test(p.extra)){switchTab(2);status(localText('ห้ามใส่รหัสผ่านในช่องพารามิเตอร์',"Do not enter passwords in parameters."),true);return false}
 if(p.clearAuth&&(!p.tls||p.verify!=='full')){switchTab(2);status(localText('Cleartext ต้องเปิด TLS และตรวจทั้ง CA กับชื่อโฮสต์',"Cleartext requires TLS and full verification."),true);return false}
 return true;
}
async function connect(test){
 const p=read();
 if(!validate(p))return;
 if(p.transport==='ssh'&&(!p.sshUser||!p.sshHost)){switchTab(1);const missing=['sshHost','sshUser'].filter(k=>!p[k]);f[missing[0]].focus();status(localText('กรุณากรอก ',"Please enter ")+missing.map(k=>({sshHost:'SSH Host',sshUser:'SSH Username',pin:'Host fingerprint (SHA256)'})[k]).join(', '),true);return}
 if(!p.tls&&p.transport==='tcp'&&!['127.0.0.1','localhost','::1'].includes(p.host)&&p.engine!=='sqlite'&&!confirm(localText('ไม่ได้บังคับใช้ TLS ต้องการเชื่อมต่อผ่านเครือข่ายนี้หรือไม่?',"TLS is optional on this connection. Continue?")))return;
 if(p.autoReconnect&&p.transport==='ssh'&&Number(p.localPort)){status('Auto Reconnect · SSH Local port = 0',true);return}
 if(!test&&p.startup&&!confirm(localText('รัน Startup script บน ',"Run startup script on ")+p.name+'?\n'+p.startup+localText('\nสคริปต์อาจแก้ไขข้อมูลในฐานข้อมูล',"\nThis script can change data.")))return;
 const start=performance.now();let connected=false;
 manager.inert=true;status(localText('กำลังเชื่อมต่อ…',"Connecting…"));
 try{
    const answer=await rpc(test?'test':'connect',p);
    connected=true;const ms=Math.round(performance.now()-start);
    if(!test){
      try{await persistProfile(p,true)}
      catch(e){alert(localText('เชื่อมต่อแล้ว แต่บันทึกโปรไฟล์ไม่สำเร็จ: ','Connected, but profile was not saved: ')+e.message)}
    }
    record(selected,test,true,ms,test?answer:answer.version);
    if(test){status(localText('เชื่อมต่อสำเร็จ • ',"Connected • ")+answer+' • '+ms+' ms');return}
    f.password.value='';f.sshPassword.value='';f.keyPass.value='';
    store.set('lastConnection',selected||'');
    status('');addServer(p,answer,stopRestoring);
 }catch(e){if(!connected)record(selected,test,false,Math.round(performance.now()-start));status(e.message,true)}
 finally{manager.inert=false}
}
const manager=el('section',{id:'connections'},
 el('div',{class:'manager'},
 el('aside',{},el('div',{class:'product'},el('img',{src:'icon.png',width:38,height:38}),'DB Studio'),
 el('button',{class:'new',onclick:()=>load()},icon('plus',15),localText(' เพิ่มเซิร์ฟเวอร์'," Add server")),
 el('div',{class:'caption'},localText('โปรไฟล์ที่บันทึกไว้',"Saved profiles")),sidebar,remove,el('button',{class:'lab-entry',onclick:showTools},icon('gear'), ' Tools · S2R Labs'),
 el('details',{class:'appearance-dock'},el('summary',{},localText('ธีมและสี',"Appearance")),themePicker().panel)),
 el('form',{novalidate:'novalidate',onsubmit:e=>{e.preventDefault();connect(false)}},
 el('div',{class:'intro'},title,el('small',{},'v1.3.1')),
 el('div',{class:'nav'},tabs),sections,
 notice,el('div',{class:'foot'},el('button',{type:'button',onclick:save},localText('บันทึกโปรไฟล์',"Save profile")),el('button',{type:'button',onclick:()=>connect(true)},localText('ทดสอบการเชื่อมต่อ',"Test connection")),el('button',{class:'primary',type:'submit'},localText('เชื่อมต่อ  →',"Connect  →"))))));
document.body.append(manager);
function previewSession(){
 const tint=themeColor[f.color.value];
 manager.classList.toggle('tinted',!!tint);
 manager.style.setProperty('--tint',tint||'var(--accent)');
}
f.color.onchange=previewSession;
f.engine.onchange=()=>{
 f.port.value=drivers[f.engine.value][1];f.pipe.value=f.engine.value==='mssql'?'sql\\query':'MySQL';
 f.database.value='';f.password.value='';f.ca.value='';f.rsa.value='';f.windows.checked=false;f.tls.checked=true;sync();
};
f.transport.onchange=()=>{f.tls.checked=f.transport.value==='tcp';sync()};
f.useSsh.onchange=()=>{f.transport.value=f.useSsh.checked?'ssh':'tcp';f.transport.onchange()};
f.clearAuth.onchange=()=>{if(f.clearAuth.checked){f.tls.checked=true;f.verify.value='full'}sync()};
f.manualPin.onchange=()=>{sync();status('');if(f.manualPin.checked)f.pin.focus()};
f.clientKey.oninput=f.clientCert.oninput=sync;
$('.moveKey').onclick=()=>{
 if(f.keyFile.value&&f.keyFile.value!==f.clientKey.value&&!confirm(localText('แทนที่คีย์ SSH ที่เลือกไว้หรือไม่?',"Replace the selected SSH key?")))return;
 f.keyFile.value=f.clientKey.value;f.clientKey.value='';f.keyPass.value='';f.sshPassword.value='';
 f.transport.value='ssh';f.sshAuth.value='key';f.sshExe.value='builtin';sync();switchTab(1);status(localText('ย้ายพาธคีย์ไปที่ SSH แล้ว โปรดตรวจสอบ Host และชื่อผู้ใช้',"Key moved to SSH. Check the host and username."));f.sshHost.focus()
};
f.sshAuth.onchange=()=>{f.sshPassword.value='';f.sshExe.value='builtin';status('');sync()};
f.sshExe.onchange=()=>{f.sshPassword.value='';sync()};
f.verify.onchange=f.windows.onchange=f.tls.onchange=sync;
const form=manager.querySelector('form');
form.addEventListener('input',keepDraft);
form.addEventListener('change',keepDraft);
const draft=store.get('connectionDraft',null);
load(store.get('lastConnection',''),draft);
if(draft)status(localText('คืนค่าฉบับร่างแล้ว โปรดตรวจสอบการตั้งค่าและกรอกรหัสผ่านอีกครั้ง','Draft restored. Review settings and re-enter credentials.'));

// Window buttons stay outside the form so a pending connection cannot disable them.
function windowAction(action,edge=0){
 window.chrome.webview.postMessage({op:'window',action,edge});
}
function frameButton(action,label,mark){
 return el('button',{type:'button',class:'wc-'+action,title:label,'aria-label':label,
   onclick:()=>windowAction(action)},el('span',{'aria-hidden':'true'},mark));
}
const zoomButton=frameButton('maximize',localText('ขยายหน้าต่าง',"Maximize"),'+');
const lights=el('div',{class:'window-lights',role:'group','aria-label':localText('ควบคุมหน้าต่าง',"Window controls"),hidden:true},
 frameButton('minimize',localText('ย่อหน้าต่าง',"Minimize"),'−'),zoomButton,frameButton('close',localText('ปิดหน้าต่าง',"Close"),'×'));
document.body.append(lights);
for(const [i,dir] of ['w','e','n','nw','ne','s','sw','se'].entries()){
 document.body.append(el('div',{class:'resize-edge edge-'+dir,'aria-hidden':'true',
  onmousedown:e=>{if(e.button===0){e.preventDefault();windowAction('resize',i+1)}}}));
}
window.chrome.webview.addEventListener('message',({data})=>{
 if(!data?.frame)return;
 document.documentElement.classList.add('unified');
 document.documentElement.classList.toggle('zoomed',data.maximized);
 lights.hidden=false;
 const label=data.maximized?localText('คืนขนาดหน้าต่าง',"Restore"):localText('ขยายหน้าต่าง',"Maximize");
 zoomButton.title=label;zoomButton.setAttribute('aria-label',label);
 zoomButton.firstChild.textContent=data.maximized?'↙':'+';
});
windowAction('ready');



window.profilesUI={profiles,add(items){
 writeProfiles([...profiles,...items]);load(items[0].uid)
}};

// Only successful connections are eligible. Never replay startup SQL or a transaction.
async function restoreServers(){
 const pending=profiles.filter(p=>p.resumeOnOpen===true && p.remember===true);
 if(!pending.length)return;
 const last=store.get('lastConnection','');
 pending.sort((a,b)=>Number(a.uid===last)-Number(b.uid===last));
 manager.inert=true;
 try{
   for(const p of pending){
     status(localText('กำลังเชื่อมต่ออีกครั้ง · ','Reconnecting · ')+p.name);
     try{
       // LocalVault fills only explicitly provided empty fields, after checking scope.
       const answer=await rpc('connect',{...p,startup:'',password:'',sshPassword:'',keyPass:''});
       addServer(p,answer,stopRestoring);
     }catch{
       if(!draft)load(p.uid);
       toast(p.name+localText(' · เชื่อมต่อไม่ได้ กรุณาตรวจสอบแล้วเชื่อมต่ออีกครั้ง',' · Reconnect failed. Review the profile and connect again.'),true);
     }
   }
 }finally{manager.inert=false;status('')}
}
restoreServers();
