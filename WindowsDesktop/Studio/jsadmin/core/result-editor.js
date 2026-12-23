const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {api,rpc} from './bridge.js';
import {el,dialog,toast} from './dom.js';

// Only direct projections from a single relation can be mapped back to a row.
export function singleSource(sql,db){
 const tokens=[];
 const re=/\s+|`(?:[^`]|\x60\x60)+`|'(?:[^']|'')*'|[\p{L}\p{M}\p{N}_$]+|[.,*=<>!%()+\-;]/uy;
 for(let i=0;i<sql.length;){
   re.lastIndex=i;
   const m=re.exec(sql);
   if(!m)return null;
   i=re.lastIndex;
   if(!m[0].trim())continue;
   tokens.push(m[0]);
 }
 if(tokens.at(-1)===';')tokens.pop();
 if(tokens.some((x,i)=>x===';'||x==='-'&&tokens[i+1]==='-'||/^(join|straight_join|union|intersect|except|group|having|into|distinct|distinctrow|with|procedure|window|over|returning|values|table)$/i.test(x)||i>0&&/^select$/i.test(x)))return null;
 let pos=0;
 const take=x=>tokens[pos]?.toLowerCase()===x && !!tokens[pos++];
 const id=()=>{const s=tokens[pos];if(!s||!/^([\p{L}\p{M}\p{N}_$]+|`.*`)$/u.test(s))return null;
   pos++;return s.startsWith('`')?s.slice(1,-1).replaceAll('``','`'):s};
 if(!take('select'))return null;
 const names=[];
 do{
   let name=take('*')?'*':id();
   if(name&&take('.'))name=take('*')?'*':id();
   if(!name)return null;
   names.push(name);
 }while(take(','));
 if(!take('from'))return null;
 let table=id();
 if(take('.')){db=table;table=id()}
 if(!db||!table)return null;
 const clause=()=>/^(where|order|limit)$/i.test(tokens[pos]);
 if(take('as')){if(!id())return null}
 else if(pos<tokens.length&&!clause()&&!id())return null;
 if(pos<tokens.length&&!clause())return null;
 if(names.includes('*')&&names.length!==1)return null;
 return {db,table,names};
}

export async function resultEditor(sql,db,r){
 if(r.results.length!==1)return;
 const result=r.results[0],cols=result.columns;
 if(!cols||!result.rows.length||new Set(cols).size!==cols.length)return;
 const sqlite=window.pane?.config.engine==='sqlite';
 if(sqlite){
   if(sql.includes(String.fromCharCode(96))||sql.includes('['))return;
   sql=sql.replace(/"([^"]+)"/g,(_,x)=>String.fromCharCode(96)+x+String.fromCharCode(96));
 }
 const src=singleSource(sql,db);
 if(!src)return;
 const {table,names}=src;
 db=src.db;
 if(names[0]!=='*'&&(names.length!==cols.length||names.some((n,i)=>n!==cols[i])))return;
 let st;
 if(sqlite){
   if(db!=='main'||table.startsWith('sqlite_'))return;
   const info=await rpc('sql',{sql:'PRAGMA main.table_xinfo("'+table.replaceAll('"','""')+'")'});
   st={type:'table',columns:info.results[0].rows.map(([,name,dataType,nn,,pk,hidden])=>({name,dataType,key:Number(pk)?'PRI':'',nullable:!Number(nn),extra:Number(hidden)?'VIRTUAL GENERATED':''}))};
 }else st=await api('structure',{db,table}).catch(()=>null);
 if(!st||st.type!=='table')return;
 const meta=new Map(st.columns.map(c=>[c.name,c]));
 const keys=st.columns.filter(c=>c.key==='PRI').map(c=>c.name);
 const unsafe=c=>/binary|blob|bit|geometry|point|polygon|linestring/i.test(c.dataType);
 if(!keys.length||keys.some(k=>!cols.includes(k)||unsafe(meta.get(k)))||cols.some(k=>!meta.has(k)))return;
 const keyOf=row=>Object.fromEntries(keys.map(k=>[k,row[cols.indexOf(k)]]));
 const edit=(row,col,refresh)=>{
   const field=meta.get(col),index=cols.indexOf(col),old=row[index];
   if(window.pane.config.readOnly||sqlite&&keys.includes(col)||unsafe(field)||/VIRTUAL GENERATED|STORED GENERATED|PERSISTENT GENERATED/i.test(field.extra)||old!==null&&typeof old==='object')return toast(localText('คอลัมน์นี้อ่านอย่างเดียว',"Read-only column"),true);
   const key=Object.fromEntries(keys.map(k=>[k,row[cols.indexOf(k)]]));
   if(Object.values(key).some(x=>x==null||typeof x==='object'))return toast(localText('Primary Key ไม่ครบ',"Incomplete primary key"),true);
   const input=el('textarea',{rows:4,value:old??'',disabled:old===null,'aria-label':col,style:'width:100%;min-width:250px'});
   const nul=el('input',{type:'checkbox',checked:old===null,onchange:e=>input.disabled=e.target.checked});
   const save=el('button',{class:'primary',onclick:async()=>{
     const value=nul.checked?null:input.value;
     if(value===(old===null?null:String(old)))return dlg.close();
     save.disabled=true;
     try{
       const updated=sqlite?await rpc('grid',{db,table,changes:[{key,values:{[col]:value},original:{[col]:old}}]}):await api('row/update',{db,table,key,values:{[col]:value},original:{col,value:old}});
       if(!(updated.changes||updated.count))throw Error(localText('ข้อมูลเปลี่ยนไปหรือไม่มีการเปลี่ยนแปลง กรุณาค้นหาใหม่',"Data changed. Run the search again."));
       row[index]=value;refresh();dlg.close();toast(localText('รอ Commit',"Pending Commit"));
     }catch(e){msg.textContent=e.message;save.disabled=false}
   }},localText('บันทึก',"Save"));
   const msg=el('p',{class:'error',role:'alert'});
   const dlg=dialog(table+' · '+col,el('div',{},el('p',{class:'muted'},keys.map(k=>k+' = '+key[k]).join(' · ')),input,field.nullable?el('label',{},nul,' NULL'):null,msg),[save]);
   input.focus();
 };
 edit.source={db,table,columns:st.columns,key:keyOf};
 return edit;
}

