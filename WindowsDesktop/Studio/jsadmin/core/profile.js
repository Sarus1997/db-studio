const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {el,icon} from './dom.js';
import {store} from './state.js';
const formatDate=t=>t?new Date(t).toLocaleString('th-TH',{dateStyle:'medium',timeStyle:'medium'}):'—';
export const stats=el('div',{class:'stats'});
let data={};
function render(){
  const metric=(label,value)=>el('div',{},el('span',{},label),el('b',{},value));
  stats.replaceChildren(
    el('div',{class:'score'},metric(localText('เชื่อมต่อสำเร็จ',"Connected"),data.ok||0),metric(localText('เชื่อมต่อไม่สำเร็จ',"Failed"),data.failed||0)),
    metric(localText('สร้างโปรไฟล์',"Created"),formatDate(data.created)),
    metric(localText('เชื่อมต่อสำเร็จล่าสุด',"Last connection"),formatDate(data.last)),
    metric(localText('พยายามเชื่อมต่อล่าสุด',"Last attempt"),formatDate(data.attempt)),
    metric(localText('ผลทดสอบล่าสุด',"Last test"),data.testTime?(data.testOk?localText('ผ่าน',"Passed"):localText('ไม่ผ่าน',"Failed"))+' · '+formatDate(data.testTime):'—'),
    metric(localText('ระยะเวลาทดสอบ',"Test duration"),data.testTime?data.latency+' ms':'—'),
    metric(localText('ทดสอบผ่าน / ไม่ผ่าน',"Tests passed / failed"),(data.pass||0)+' / '+(data.fail||0)),
    metric(localText('เซิร์ฟเวอร์ล่าสุด',"Last server"),data.version||'—'),
    el('small',{},localText('นับการเชื่อมต่อจริงแยกจากการกด Test • บันทึกโปรไฟล์เพื่อเก็บสถิติไว้บนเครื่องนี้',"Tests and connections are counted separately. Save a profile for local statistics."))
  );
}
export function loadStats(id){data=id?store.get('stats.'+id,{}):{};render()}
export function saveStats(id,created=false){
 if(created)data.created=Date.now();
 if(id)store.set('stats.'+id,data);
 render();
}
export function record(id,test,success,ms,version){
 const key=test?(success?'pass':'fail'):(success?'ok':'failed');
 data[key]=(data[key]||0)+1;
 if(test){data.testTime=Date.now();data.testOk=success;data.latency=ms}
 else {data.attempt=Date.now();if(success)data.last=data.attempt}
 if(success)data.version=version;
 saveStats(id);
}
export const themeColor={none:'',blue:'#3078c9',green:'#19815b',orange:'#b3660a',red:'#ba3a44',purple:'#8252ca'};
export function colorSession(p){
 if(!themeColor[p.color])return;
 const app=document.querySelector('.app');
 app.style.setProperty('--session-color',themeColor[p.color]);
 app.classList.add('colored');
}
export function preferences(input,select,file,check,details,pass){
 const numeric=(min,max)=>({type:'number',min,max});
 return [
 ['SSH tunnel',icon('key',16),[
 check('useSsh',localText('ใช้ SSH tunnel',"Use SSH tunnel")),
 el('small',{class:'sshAdvice'}),
 el('div',{class:'endpoint'},input('sshHost','Host / IP',{placeholder:'ssh.example.com'}),input('sshPort','Port',numeric(1,65535))),
 input('sshUser',localText('ชื่อผู้ใช้ SSH',"SSH username"),{placeholder:'Username'}),
 select('sshAuth',localText('วิธียืนยันตัวตน',"Authentication method"),{password:'Password',key:'Public Key',agent:'Agent (Pageant)'}),
 file('keyFile',localText('Private key ของ SSH',"SSH private key")),input('sshPassword',localText('รหัสผ่าน SSH',"SSH password"),pass),
 el('small',{class:'authHelp'}),
 el('details',{class:'sshOptions'},el('summary',{},localText('ตั้งค่า SSH ขั้นสูง',"Advanced SSH settings")),
 select('sshExe',localText('โปรแกรม SSH',"SSH client"),{builtin:localText('SSH.NET  ·  ในตัว',"SSH.NET  ·  Built in"),plink:'PuTTY  ·  plink.exe'}),
 el('div',{class:'endpoint'},input('sshTimeout',localText('Timeout (วินาที)',"Timeout (seconds)"),numeric(1,300)),input('localPort','Local port',{...numeric(0,65535),placeholder:localText('0 = เลือกอัตโนมัติ',"0 = automatic")})),
 check('manualPin',localText('กรอก Host fingerprint (SHA256) เอง',"Enter host fingerprint (SHA256) manually")),input('pin','Host fingerprint',{placeholder:'SHA256:…'}))]],
 [localText('ขั้นสูง',"Advanced"),icon('gear',16),[
 file('startup','Startup script (.sql)'),input('queryTimeout',localText('Query timeout (วินาที)',"Query timeout (seconds)"),numeric(1,86400)),
 input('ping',localText('Ping ทุก (วินาที)',"Ping interval (seconds)"),{...numeric(0,86400),placeholder:localText('0 = ปิด',"0 = off")}),
 check('clientTime',localText('ใช้เขตเวลาเครื่องนี้เมื่อเชื่อมต่อ',"Use local time zone on connect")),check('fullStatus',localText('โหลดสถานะตารางแบบละเอียด',"Detailed table status")),
 check('unicode',localText('กำหนด Unicode เป็น utf8mb4',"Use utf8mb4")),check('compress',localText('บีบอัดข้อมูล MySQL',"Compress MySQL traffic")),
 check('clearAuth',localText('Cleartext authentication • ใช้ TLS และตรวจชื่อโฮสต์เสมอ',"Cleartext authentication • Require TLS and hostname verification")),
 el('small',{class:'clearHelp'},localText('ไดรเวอร์เลือกรูปแบบยืนยันตัวตนตามเซิร์ฟเวอร์ ตัวเลือกนี้บังคับใช้ TLS พร้อมตรวจชื่อโฮสต์',"Driver negotiates authentication. TLS and hostname checks are mandatory with this option.")),file('rsa','MySQL RSA public key'),select('color',localText('สีพื้นหลังเซสชัน',"Session color"),{none:localText('ตามธีม',"Theme"),blue:localText('น้ำเงิน',"Blue"),green:localText('เขียว',"Green"),orange:localText('ส้ม',"Orange"),red:localText('แดง',"Red"),purple:localText('ม่วง',"Purple")}),
 input('hidePattern',localText('ซ่อนฐานข้อมูล (Regex)',"Hide databases (Regex)"),{placeholder:'^(sys|mysql|test_)'}),
 file('logFile',localText('บันทึกคำสั่ง (.log)',"Statement log (.log)")),check('ddl','DDL  ·  CREATE, ALTER, DROP, …'),check('dml','DML  ·  INSERT, UPDATE, DELETE, …'),
 input('extra','Connection parameters',{placeholder:'Application Name=DB Studio; …'}),el('small',{class:'paramHelp'}),
 input('note',localText('หมายเหตุ',"Notes")),details,el('small',{},localText('บันทึก log เฉพาะเมื่อเลือกประเภทคำสั่ง • ปิดบังค่าข้อความและข้ามคำสั่งเกี่ยวกับรหัสผ่าน',"Only selected statement types are logged. String values are masked and password commands skipped."))]],
 ['SSL / TLS',icon('key',16),[
 check('tls',localText('ใช้ SSL / TLS',"Use SSL / TLS")),el('small',{class:'sslAdvice'}),
 select('verify',localText('การตรวจใบรับรอง',"Verification"),{full:localText('ตรวจ CA และชื่อโฮสต์ (แนะนำ)',"Verify CA and hostname (recommended)"),ca:localText('ตรวจ CA เท่านั้น',"Verify CA only")}),
 file('ca','CA certificate'),
 el('details',{class:'tlsClient'},el('summary',{},localText('ใบรับรองไคลเอนต์ (mTLS)',"Client certificate (mTLS)")),
 el('small',{},localText('ใช้เมื่อฐานข้อมูลกำหนดให้ส่งใบรับรองไคลเอนต์ เลือกไฟล์ PEM ที่จับคู่กัน',"Use a matching PEM pair when the database requires a client certificate.")),
 file('clientCert','Client certificate'),file('clientKey','TLS private key'),
 input('keyPass','Key passphrase',pass),
 el('button',{type:'button',class:'moveKey'},localText('ใช้คีย์นี้ใน SSH → Public Key',"Use this key for SSH → Public Key"))),
 el('details',{class:'tlsExtra'},el('summary',{},localText('ตั้งค่า TLS ขั้นสูง',"Advanced TLS settings")),
 input('cipher','SSL cipher',{placeholder:localText('ค่าเริ่มต้นของ Windows หรือรายการคั่นด้วย ,',"Windows default or comma-separated list")}),
 el('small',{class:'cipherHelp'},localText('แอปตรวจ cipher หลังยืนยันตัวตน และยกเลิกก่อนเปิดเซสชันหากไม่ตรง',"The app verifies the negotiated cipher after authentication and closes on mismatch.")))]],
 [localText('สถิติ',"Statistics"),icon('chart',16),[stats]]
 ];
}

