import {S} from './state.js';
import {qi} from './sql-utils.js';
import {PRIV_LIST} from './constants.js';
let token='',seq=0;
const pending=new Map(), historyLog=[];
export function activate(value){token=value}
if(window===top)window.chrome.webview.addEventListener('message',({data:{id,value,error}})=>{
 const p=pending.get(id);if(!p)return;
 pending.delete(id);if(error)p.reject(new Error(error));else p.resolve(value);
});
export function rpc(op,b={}){
 if(window.pane)return window.pane.request(op,b);
 return send(op,b,token);
}
export function send(op,b,token){
 return new Promise((resolve,reject)=>{
   const id=++seq;
   pending.set(id,{resolve,reject});window.chrome.webview.postMessage({...b,token,id,op});
 });
}
const query=async(sql,args=[],db='')=>(await rpc('sql',{sql,args,db,complete:true,maxRows:100000})).results[0];
const rows=async(...params)=>(await query(...params)).rows||[];
const list=async(...params)=>(await rows(...params)).map(r=>r[0]);
const full=(db,t)=>qi(db)+'.'+qi(t);
const exact=(value,set)=>{if(!set.includes(value))throw new Error('Invalid option');return value};
const uint=x=>{if(!/^\d+$/.test(String(x)))throw new Error('Invalid integer');return String(x)};
const isSystem=name=>['mysql','sys','information_schema','performance_schema'].includes(name);
const tableList=async db=>(await rows("SELECT TABLE_NAME,TABLE_TYPE,ENGINE,TABLE_ROWS,DATA_LENGTH+INDEX_LENGTH,TABLE_COLLATION,AUTO_INCREMENT,TABLE_COMMENT FROM information_schema.tables WHERE TABLE_SCHEMA=@p0 ORDER BY TABLE_NAME",[db])).map(([name,ty,engine,rows,size,collation,autoInc,comment])=>({name,type:ty.includes('VIEW')?'view':'table',engine,rows,size,collation,autoInc,comment}));
async function columns(db,table){
 const r=await rows("SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,DATA_TYPE,IS_NULLABLE,COLUMN_DEFAULT,COLUMN_KEY,EXTRA,COLLATION_NAME,COLUMN_COMMENT FROM information_schema.columns WHERE TABLE_SCHEMA=@p0 "+(table?"AND TABLE_NAME=@p1":"")+" ORDER BY TABLE_NAME,ORDINAL_POSITION",table?[db,table]:[db]);
 return r.map(([t,name,type,dataType,nu,dflt,key,extra,collation,comment])=>({t,name,type,dataType,nullable:nu==='YES',dflt,key,extra,collation,comment}));
}
async function foreign(db,table){
 const r=await rows(`SELECT k.TABLE_NAME,k.CONSTRAINT_NAME,k.COLUMN_NAME,k.REFERENCED_TABLE_NAME,k.REFERENCED_COLUMN_NAME,c.DELETE_RULE,c.UPDATE_RULE
 FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS c
 ON k.CONSTRAINT_SCHEMA=c.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME=c.CONSTRAINT_NAME AND k.TABLE_NAME=c.TABLE_NAME
 WHERE k.TABLE_SCHEMA=@p0 AND k.REFERENCED_TABLE_NAME IS NOT NULL ${table?'AND k.TABLE_NAME=@p1':''}`,table?[db,table]:[db]);
 return r.map(([t,name,col,refTable,refCol,onDelete,onUpdate])=>({t,name,col,refTable,refCol,onDelete,onUpdate}));
}
function keyWhere(key,args){
 const keys=Object.keys(key);
 if(!keys.length||keys.some(k=>key[k]==null||typeof key[k]==='object'))throw new Error('ต้องใช้ Primary Key ที่ไม่ใช่ไบนารี');
 return keys.map(k=>qi(k)+'=@p'+(args.push(key[k])-1)).join(' AND ');
}
async function rowAction(action,b){
 const {db,table,values}=b,T=full(db,table),args=[];
 const param=v=>'@p'+(args.push(v)-1);
 let sql;
 if(window.pane&&action==='update'&&b.original&&!Object.hasOwn(b.key,b.original.col)){
   const result=await rpc('grid',{db,table,changes:[{key:b.key,values,original:{[b.original.col]:b.original.value}}]});historyLog.unshift({db,table,time:Date.now(),action,detail:'1 row'});return {changes:result.count};
 }
 if(action==='statement'){
   if(!/^INSERT (?:IGNORE )?INTO /i.test(b.statement))throw Error('Invalid insert');
   sql=b.statement;
 }else if(action==='insert'||action==='insert-many'){
    const cols=values?Object.keys(values):b.columns;
    const data=values?[Object.values(values)]:b.rows;
    if(data.some(r=>r.length!==cols.length))throw new Error('จำนวนคอลัมน์ไม่ตรงกัน');
    sql=`INSERT INTO ${T} (${cols.map(qi)}) VALUES `+data.map(r=>'('+r.map(param)+')').join(',');
 }else{
   const primary=(await columns(db,table)).filter(c=>c.key==='PRI').map(c=>c.name);
   const keys=b.keys||[b.key];
   if(!primary.length||keys.some(k=>Object.keys(k).length!==primary.length||!primary.every(x=>Object.hasOwn(k,x))))throw new Error('Primary Key ไม่ตรงกับตาราง');
   let where=keys.map(k=>'('+keyWhere(k,args)+')').join(' OR ');
   if(action==='update'&&b.original){
     const {col,value}=b.original;
     if(Object.keys(values).length!==1||!Object.hasOwn(values,col))throw Error('Invalid edit');
     where+=' AND '+qi(col)+' <=> '+param(value);
   }
   if(action==='update')sql=`UPDATE ${T} SET `+Object.entries(values).map(([k,v])=>qi(k)+'='+param(v)).join(',')+' WHERE '+where+' LIMIT 1';
   else{exact(action,['delete','delete-many']);sql=`DELETE FROM ${T} WHERE ${where} LIMIT ${keys.length}`}
 }
 if(window.pane){
    const engine=(await rows('SELECT ENGINE FROM information_schema.tables WHERE TABLE_SCHEMA=@p0 AND TABLE_NAME=@p1',[db,table]))[0]?.[0];
    if(String(engine).toLowerCase()!=='innodb')throw Error('ต้องใช้ InnoDB เพื่อแก้ไขผ่านฟอร์มและ Rollback ได้');
 }
 const r=window.pane?(await rpc('editRow',{sql,args,db})).results[0]:await query(sql,args);
 if(action==='update'&&b.original&&!r.affectedRows)throw Error('ข้อมูลเปลี่ยนไป กรุณาโหลดตารางใหม่');
 historyLog.unshift({db,table,time:Date.now(),action,detail:r.affectedRows+' rows'});
 historyLog.length=Math.min(500,historyLog.length);
 return {...r,changes:r.affectedRows};
}
async function users(action,b){
 const {user,host,db,table}=b;
 const account=qi(user)+'@'+qi(host),params=[];
 const execute=(sql,extra=[])=>query(sql,[...params,...extra]).catch(e=>{if(extra.length)throw new Error('ตั้งค่าบัญชีไม่สำเร็จ โปรดตรวจสิทธิ์และข้อกำหนดรหัสผ่าน');throw e});
 const scopeName=name=>qi(name.replace(/[\\_%]/g,'\\$&'))+'.*';
 if(action==='public'){
   if(!/mariadb/i.test((await list("SELECT VERSION()"))[0]))return [];
   return list('SHOW GRANTS FOR PUBLIC').catch(()=>['ตรวจสอบสิทธิ์ PUBLIC ไม่ได้']);
 }
 if(!user||!host)throw new Error('User and host required');
 if(action==='grants')return list('SHOW GRANTS FOR '+account,params);
 if(action==='create'){
   if(b.privileges!=='NONE'&&!db&&!b.createDb)throw new Error('เลือกฐานข้อมูล');
   await execute('CREATE USER '+account+' IDENTIFIED BY @p0',[b.password]);
   try{
     if(b.createDb)await query('CREATE DATABASE '+qi(user));
     if(b.privileges!=='NONE')await execute('GRANT '+(b.privileges==='ALL'?'ALL PRIVILEGES':'SELECT')+' ON '+scopeName(db||user)+' TO '+account);
   }catch(e){throw new Error('สร้างบัญชีแล้ว แต่ตั้งค่าสิทธิ์ไม่ครบ • '+e.message)}
   return true;
 }
 if(action==='drop')return execute('DROP USER '+account);
 if(action==='rename')return execute('RENAME USER '+account+' TO '+qi(b.newName)+'@'+qi(b.newHost));
 if(action==='password')return execute('ALTER USER '+account+' IDENTIFIED BY @p0',[b.password]);
 if(action==='lock')return execute('ALTER USER '+account+' ACCOUNT '+(b.lock?'LOCK':'UNLOCK'));
 if(action==='limits')return execute('ALTER USER '+account+` WITH MAX_QUERIES_PER_HOUR ${uint(b.qph)} MAX_UPDATES_PER_HOUR ${uint(b.uph)} MAX_CONNECTIONS_PER_HOUR ${uint(b.cph)} MAX_USER_CONNECTIONS ${uint(b.muc)}`);
 if(action==='grant'){
   const privs=b.privileges.map(p=>exact(p,[...PRIV_LIST,'ALL PRIVILEGES'])+(b.columns?.length?' ('+b.columns.map(qi)+')':''));
   return execute((b.revoke?'REVOKE ':'GRANT ')+privs.join(',')+' ON '+(table?full(db,table):scopeName(db))+(b.revoke?' FROM ':' TO ')+account);
 }
 if(action==='scope'&&b.confirmReplace){
   exact(b.scope,['selected','all','none']);
   const targets=b.scope==='selected'?b.selection.flatMap(x=>x.tables?x.tables.map(t=>full(x.db,t)):[scopeName(x.db)]):b.scope==='none'?[]:S.dbs.filter(d=>!d.system).map(d=>scopeName(d.name));
   await execute('REVOKE ALL PRIVILEGES, GRANT OPTION FROM '+account);
   try{for(const target of targets)await execute('GRANT SELECT ON '+target+' TO '+account)}
   catch(e){throw new Error('ถอนสิทธิ์เดิมแล้ว แต่กำหนดสิทธิ์ใหม่ไม่ครบ • '+e.message)}
   return true;
 }
 throw new Error('Unknown user operation');
}
export async function api(path,body={}){
 const [op,q]=path.split('?'),b={...Object.fromEntries(new URLSearchParams(q)),...body};
 if(window.pane&&['databases','tables','structure','schema','collations'].includes(op))
    return window.pane.catalog([op,b.db,b.table],()=>resolveApi(op,b));
 return resolveApi(op,b);
}
async function resolveApi(op,b){
 const {db,table,name}=b,T=full(db,table);
 if(op.startsWith('row/'))return rowAction(op.slice(4),b);
 if(op.startsWith('user/'))return users(op.slice(5),b);
 switch(op){
 case 'auth/status':return S.auth;
 case 'auth/logout':
    await rpc('disconnect');sessionStorage.clear();window.history.replaceState(null,'','/index.html');location.reload();return new Promise(()=>{});
 case 'sql':return rpc('sql',b);
 case 'databases':{
    const dbs=(await rows(`SELECT s.SCHEMA_NAME,s.DEFAULT_COLLATION_NAME,COUNT(t.TABLE_NAME),${S.fullStatus===false?"0":"COALESCE(SUM(t.DATA_LENGTH+t.INDEX_LENGTH),0)"}
 FROM information_schema.SCHEMATA s LEFT JOIN information_schema.TABLES t ON s.SCHEMA_NAME=t.TABLE_SCHEMA GROUP BY s.SCHEMA_NAME,s.DEFAULT_COLLATION_NAME ORDER BY 1`)).map(([name,collation,tables,size])=>({name,collation,tables,size,system:isSystem(name)}));
    if(!S.hidePattern)return dbs;
    const visible=new Set(await rpc('visible',{names:dbs.map(d=>d.name)}));
    return dbs.filter(d=>visible.has(d.name));
 }
 case 'tables':
    if(S.fullStatus===false)return (await rows("SELECT TABLE_NAME,TABLE_TYPE FROM information_schema.tables WHERE TABLE_SCHEMA=@p0 ORDER BY TABLE_NAME",[db])).map(([name,ty])=>({name,type:ty.includes('VIEW')?'view':'table'}));
    return tableList(db);
 case 'collations':return list('SELECT COLLATION_NAME FROM information_schema.COLLATIONS ORDER BY 1');
 case 'db/create':
    if(!/^[A-Za-z0-9_]+$/.test(b.collation))throw new Error('Invalid collation');
    return query('CREATE DATABASE '+qi(name)+' COLLATE '+b.collation);
 case 'db/drop':return query('DROP DATABASE '+qi(name));
 case 'table/drop':{
    const meta=(await tableList(db)).find(t=>t.name===table);
    return query((meta?.type==='view'?'DROP VIEW ':'DROP TABLE ')+T);
 }
 case 'table/empty':return query('TRUNCATE TABLE '+T);
 case 'schema':{
    const tables=Object.fromEntries((await (S.fullStatus===false?tableList(db):api("tables",{db}))).map(t=>[t.name,{...t,columns:[]}]));
    for(const c of await columns(db))tables[c.t]?.columns.push(c);
    return {tables,fks:await foreign(db)};
 }
 case 'structure':{
    const meta=(await (S.fullStatus===false?tableList(db):api('tables',{db}))).find(t=>t.name===table);
    if(!meta)throw new Error('ไม่พบตาราง');
    const indexes=new Map();
    if(meta.type!=='view')for(const [name,non,col,type] of await rows('SELECT INDEX_NAME,NON_UNIQUE,COLUMN_NAME,INDEX_TYPE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@p0 AND TABLE_NAME=@p1 ORDER BY INDEX_NAME,SEQ_IN_INDEX',[db,table])){
      if(!indexes.has(name))indexes.set(name,{name,unique:!Number(non),type,columns:[]});
      indexes.get(name).columns.push(col);
    }
    return {...meta,meta,indexes:[...indexes.values()],columns:await columns(db,table),foreignKeys:await foreign(db,table),sql:(await rows('SHOW CREATE TABLE '+T))[0][1]};
 }
 case 'objects':return {
   views:(await tableList(db)).filter(t=>t.type==='view'),
   triggers:(await rows('SELECT TRIGGER_NAME,EVENT_OBJECT_TABLE,ACTION_TIMING,EVENT_MANIPULATION FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=@p0',[db])).map(([name,tbl,timing,event])=>({name,tbl,timing,event})),
   routines:(await rows('SELECT ROUTINE_NAME,ROUTINE_TYPE,DEFINER FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=@p0',[db])).map(([name,type,definer])=>({name,type,definer})),
   events:(await rows('SELECT EVENT_NAME,STATUS,EVENT_TYPE FROM information_schema.EVENTS WHERE EVENT_SCHEMA=@p0',[db])).map(([name,status,type])=>({name,status,type}))};
 case 'object/code':case 'object/drop':{
    const type=exact(b.type,['VIEW','FUNCTION','PROCEDURE','TRIGGER','EVENT']),obj=type+' '+full(db,name);
    if(op.endsWith('drop'))return query('DROP '+obj);
    const r=await query('SHOW CREATE '+obj);
    return {sql:r.rows[0][r.columns.findIndex(n=>/create |sql original/i.test(n))]};
 }
 case 'search':{
   const found=[];
   const groups=Object.groupBy(await columns(db),c=>c.t);
   for(const [table,cols] of Object.entries(groups)){
     const cond=cols.map(c=>'CAST('+qi(c.name)+' AS CHAR) LIKE @p0').join(' OR ');
     const count=(await list('SELECT COUNT(*) FROM '+full(db,table)+' WHERE '+cond,['%'+b.q+'%']))[0];
     if(Number(count))found.push({table,count});
   }
   return {found};
 }
 case 'server':{
   const [[version,port]]=await rows('SELECT VERSION(),@@port');
   const status=Object.fromEntries(await rows('SHOW GLOBAL STATUS'));
   return {version,port,status,variables:await rows('SHOW GLOBAL VARIABLES'),engines:(await rows('SHOW ENGINES')).map(r=>r.slice(0,3)),charsets:await rows('SHOW CHARACTER SET')};
 }
 case 'processlist':return (await rows('SHOW FULL PROCESSLIST')).map(r=>r.slice(0,8));
 case 'process/kill':return query('KILL '+uint(b.id));
 case 'history':return historyLog.filter(x=>x.db===db&&x.table===table);
 case 'users':return (await rows('SELECT User,Host FROM mysql.user ORDER BY 1,2')).map(([user,host])=>({user,host,protected:['root','mysql.sys','mysql.session','mysql.infoschema','mariadb.sys'].includes(user)}));
 default:throw new Error('Unknown command '+op);
 }
}
document.addEventListener('click',async e=>{
 const href=e.target.closest('a')?.getAttribute('href');
 if(!href?.startsWith('/jsadmin/api/'))return;
 e.preventDefault();
 try{
   const p=Object.fromEntries(new URLSearchParams(href.split('?')[1]));
   if(href.startsWith('/jsadmin/api/blob?')){
      const args=[],where=keyWhere(JSON.parse(p.key),args);
      await rpc('save',{format:'blob',sql:'SELECT '+qi(p.column)+' FROM '+full(p.db,p.table)+' WHERE '+where+' LIMIT 1',args});
   }else{
      const all=p.db==='*',items=[];
      for(const db of all?S.dbs.filter(d=>!d.system).map(d=>d.name):[p.db]){
        const names=p.table?[p.table]:p.tables?JSON.parse(p.tables):(await tableList(db)).filter(t=>t.type==='table').map(t=>t.name);
        for(const table of names)items.push({db,table});
      }
      if(!items.length)throw new Error('ไม่มีตารางให้ส่งออก');
      await rpc('save',{items,all,format:p.format||'sql',drop:p.drop==='1',gzip:p.gzip==='1',content:p.content});
   }
 }catch(err){alert(err.message)}
});
