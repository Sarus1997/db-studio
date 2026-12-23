const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {resultEditor} from './core/result-editor.js';
import {approveSQL} from './core/approval.js';
import {themePicker} from './components/theme-picker.js';
import {el,icon,dialog} from './core/dom.js';
import {showResults} from './components/data-table.js';
import {rpc} from './core/api.js';

const drivers={
 mysql:['MySQL / MariaDB',3306,'MySqlConnector'],
 postgres:['PostgreSQL',5432,'Npgsql'],
 mssql:['Microsoft SQL Server',1433,'Microsoft.Data.SqlClient'],
 firebird:['Firebird',3050,'Firebird .NET'],
 sqlite:['SQLite',0,'Microsoft.Data.Sqlite']
};
const $=s=>document.querySelector(s);
export async function explorer(engine,name,version){
 const info={
   sqlite:"SELECT '',name,type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
   mssql:"SELECT TABLE_SCHEMA,TABLE_NAME,TABLE_TYPE FROM INFORMATION_SCHEMA.TABLES ORDER BY 1,2",
   postgres:"SELECT table_schema,table_name,table_type FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2",
   firebird:"SELECT '',TRIM(RDB$RELATION_NAME),RDB$RELATION_TYPE FROM RDB$RELATIONS WHERE COALESCE(RDB$SYSTEM_FLAG,0)=0 ORDER BY 2"
 }[engine];
 const quote=x=>engine==='mssql'?'['+x.replaceAll(']',']]')+']':'"'+x.replaceAll('"','""')+'"';
 const ta=el('textarea',{class:'sql',rows:window.pane.config.table?3:8,value:window.pane.config.statement||(window.pane.config.home?info+';':''),spellcheck:'false'});
 const out=el('div',{class:'panel'}),list=el('div',{class:'tree'}),filter=el('input',{placeholder:localText('ค้นหาตาราง…',"Find a table…")});
 const catalog=()=>window.pane.catalog(['explorer'],()=>rpc('sql',{sql:info,maxRows:20000}));
 filter.value=window.pane.side?.filter||'';
 const run=async(event)=>{
    const requested=ta.value;
    if(runBtn.disabled||!ta.value.trim()||!await approveSQL(requested)||ta.value!==requested||runBtn.disabled)return;
    document.querySelector('.tx-note')?.remove();
    runBtn.disabled=true;if(event)window.pane.history(requested);out.replaceChildren(el('p',{class:'skeleton'},localText('กำลังประมวลผล…',"Running…")));
    try{
      const statement=ta.value,result=!event&&statement===info+';'?await catalog():await rpc('sql',{sql:statement,userQuery:true});
      if(!event&&statement===info+';')window.showStats(result);
      const editor=engine==='sqlite'?await resultEditor(statement,'main',result).catch(()=>null):null;
      showResults(out,result,'result',editor);if(!filter.oninput||window.pane.needsCatalog())await refresh()
    }
    catch(e){out.replaceChildren(el('p',{class:'error'},e.message))}
    finally{runBtn.disabled=false}
 };
 window.reloadTable=()=>{
   if(window.pane.config.statement && ta.value===window.pane.config.statement){run();return true}
   return false;
 };
 const runBtn=el('button',{class:'primary',onclick:run},localText('รัน SQL  (Ctrl+Enter)',"Run SQL  (Ctrl+Enter)"));
 const refresh=window.refreshExplorer=async()=>{
   try{
    const version=window.pane.revision();
    const rows=(await catalog()).results[0].rows;
    if(version!==window.pane.revision())return;
    window.pane.loaded(version);
    const draw=()=>list.replaceChildren(...rows.filter(r=>r.slice(0,2).join('.').toLowerCase().includes(filter.value.toLowerCase())).map(([s,t])=>{
       const full=[s,t].filter(Boolean).map(quote).join('.');
       return el('button',{class:'link'+(window.pane.config.table===t?' on':''),onclick:()=>{window.pane.table(s,t,'SELECT '+(engine==='mssql'?'TOP 100 ':engine==='firebird'?'FIRST 100 ':'')+'* FROM '+full+(['sqlite','postgres'].includes(engine)?' LIMIT 100':'')+';')}},icon('table',14),' ',[s,t].filter(Boolean).join('.'));
    }));
    filter.oninput=draw;draw();
   }catch(e){list.textContent=e.message}
 };
 ta.onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();run(e)}};
 $('#side').replaceChildren(el('div',{class:'brand'},icon('server',16),' ',name),filter,list);
 $('#topbar').replaceChildren(el('strong',{class:'grow'},drivers[engine][0]+' '+version),el('button',{onclick:()=>dialog(localText('ธีมและสี',"Appearance"),themePicker().panel,[])},localText('ธีม',"Theme")),el('button',{onclick:window.refreshPane},localText('รีเฟรช',"Refresh")),el('button',{onclick:()=>window.pane.manager()},localText('เปลี่ยนเซิร์ฟเวอร์',"Switch server")));
 const file=el('input',{type:'file',hidden:true,accept:'.sql',onchange:async()=>{if(file.files[0]){ta.value=await file.files[0].text();ta.dispatchEvent(new Event('input',{bubbles:true}))}}});
 $('#main').setAttribute('aria-busy','false');
 $('#main').replaceChildren(el('h1',{},window.pane.config.table||'SQL Studio'),ta,el('div',{class:'bar'},runBtn,el('button',{onclick:()=>{ta.value='';ta.dispatchEvent(new Event('input',{bubbles:true}))}},localText('ล้าง',"Clear")),el('button',{onclick:()=>file.click()},icon('up',13),localText(' เปิดไฟล์ SQL'," Open SQL file")),file),out);
 if(ta.value)await run();else await refresh();
}


