const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {S,hashFor} from './core/state.js';
import {colorSession} from './core/profile.js';
import {route,initNavigation,renderMain} from './router.js';
import {explorer} from './explorer.js';
import {el,toast} from './core/dom.js';
import {resetTree,renderSide,syncBranches} from './components/sidebar.js';
import {api} from './core/bridge.js';
import {tabsFor} from './core/nav.js';
import {tableViews} from './views/table.js';

const p=window.pane.config;
for(const ev of ['pointermove','pointerdown','keydown','wheel'])document.addEventListener(ev,window.pane.activity,true);
window.addEventListener('error',parent.recordIssue);
window.addEventListener('unhandledrejection',parent.recordIssue);
const footer=document.querySelector('.studio-credit');
const status=el('span'),totals=el('span',{class:'totals'});
footer.replaceChildren(status,totals,el('strong',{},'S2R Labs'));
window.showStats=r=>status.textContent=[p.name,S.db||p.db||p.engine,p.readOnly?'Read Only':p.environment,r&&r.ms+' ms',r&&(r.results[0]?.rows?.length??r.results[0]?.affectedRows??0)+' rows'].filter(Boolean).join('  ·  ');
window.showStats();
const app=document.querySelector('.app'),grip=el('div',{class:'side-grip',role:'separator'});
let collapsed=localStorage.getItem('lab.collapsed')==='1';
function size(w=Number(localStorage.getItem('lab.width'))||250){
 collapsed=localStorage.getItem('lab.collapsed')==='1';
 const width=collapsed?0:Math.max(165,Math.min(w,innerWidth*.45));
 document.body.style.setProperty('--side-width',width+'px');
 app.classList.toggle('folded',collapsed);
}
window.toggleSidebar=()=>{collapsed=!collapsed;localStorage.setItem('lab.collapsed',collapsed?'1':'0');size()};
grip.onpointerdown=e=>{grip.setPointerCapture(e.pointerId);e.preventDefault()};
grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId)){size(e.clientX);localStorage.setItem('lab.width',String(e.clientX))}};
document.body.append(grip);window.addEventListener('resize',size.bind(null,undefined));size();
S.auth={checked:true,authenticated:true,username:p.user,name:p.name,isDefault:false};
S.fullStatus=p.fullStatus;S.hidePattern=p.hidePattern;
window.tabDB=()=>S.db;
if(p.sql)document.body.classList.add('sql-doc');
window.openView=(id,search)=>{
 if(!S.mysql||!tabsFor().some(([item])=>item===id))return;
 if(search){
    S.browse.page=1;S.browse.q=search.q||'';S.browse.filters=search.filter?[search.filter]:[];S.browse.showFilter=!!search.filter;
 }
 if(S.tab!==id||search){S.tab=id;renderMain()}
};
document.body.classList.add('pane');
document.querySelector('.app').hidden=false;
colorSession(p);
const sidebar=document.querySelector('#side');
window.sidebarState=()=>({scroll:sidebar.scrollTop,filter:S.mysql?S.sideFilter:sidebar.querySelector('input')?.value||''});
window.resetTree=resetTree;
let catalogTicket=0;
window.refreshCatalog=async()=>{
 if(!S.mysql)return window.refreshExplorer?.();
 const revision=window.pane.revision(), ticket=++catalogTicket,db=S.db;
 const [dbs,tables]=await Promise.all([api('databases'),db?api('tables',{db}):[]]);
 if(revision!==window.pane.revision()||ticket!==catalogTicket||S.db!==db)return;
 S.dbs=dbs;S.tables=tables;
 window.pane.loaded(revision);
 renderSide();
};
const editing=()=>document.querySelector('dialog[open],.cell-editable input');
function unavailable(){
 if(!S.mysql||!S.db||S.tab==='sql')return false;
 const missing=!S.dbs.some(x=>x.name===S.db)||(S.table&&!S.tables.some(x=>x.name===S.table));
 if(!missing)return false;
 document.querySelector('#main').replaceChildren(el('p',{class:'tx-note'},localText('ไม่พบฐานข้อมูลหรือตารางนี้แล้ว เลือกจากแถบด้านซ้าย หรือกด F5 เพื่อตรวจอีกครั้ง','This database or table is unavailable. Select another item or press F5 to retry.')));
 return true;
}
async function refreshGrid(){
 const box=document.querySelector('#main > .panel');
 if(editing()||unavailable())return;
 if(!box)return renderMain();
 const grid=box.querySelector('.scroll');
 const x=grid?.scrollLeft,y=grid?.scrollTop;
 await tableViews.browse(box);
 const current=box.querySelector('.scroll');
 if(grid&&current)current.scrollTo(x,y);
}
window.resumePane=async reason=>{
 size();
 const dirty=window.pane.needsCatalog();
 if(S.mysql&&!dirty)syncBranches();
 if(!reason&&!dirty)return;
 try{
  if(dirty)await window.refreshCatalog();
  if(editing()){toast(localText('ข้อมูลอาจเปลี่ยนแล้ว กด F5 หลังแก้ไขเสร็จ','Data may have changed. Press F5 after editing.'));return}
  if(dirty&&unavailable())return;
  if(S.mysql&&dirty&&['databases','tables','structure'].includes(S.tab))return renderMain();
  if(reason)await window.syncResults(reason);
 }catch(e){toast(e.message,true)}
};
window.refreshPane=async()=>{
 if(editing())return toast(localText('กรุณาแก้ไขให้เสร็จก่อนรีเฟรช','Finish editing before refreshing'));
 window.pane.invalidate();
 try{
  if(!S.mysql){await window.refreshCatalog();window.reloadTable?.();return}
  if(S.tab==='sql')return await window.refreshCatalog();
  if(S.tab==='browse'){
   await window.refreshCatalog();
   return await refreshGrid();
  }
  await route();
 }catch(e){toast(e.message,true)}
};
window.syncResults=action=>{
 if(!S.mysql&&window.reloadTable?.())return;
 if(S.mysql && S.tab==='browse')return refreshGrid();
 else if(document.querySelector('.sheet,.cell-editable')){
  document.querySelectorAll('.sheet,.cell-editable').forEach(e=>e.inert=true);
  document.querySelectorAll('.result-pager button').forEach(e=>e.disabled=true);
  document.querySelector('.tx-note')?.remove();
  document.querySelector('#main').prepend(el('p',{class:'tx-note'},action.toUpperCase()+localText(' • โหลดข้อมูลใหม่ก่อนแก้ไขต่อ'," • Refresh the results before editing")));
 }
};
document.addEventListener('input',e=>{
 if(e.target.matches('textarea.sql')){window.pane.dirty(!!e.target.value);window.pane.draft(e.target.value)}
});
document.addEventListener('keydown',e=>{
 if(e.key==='F5'){e.preventDefault();window.refreshPane();return}
 if(!e.ctrlKey)return;
 if(e.key.toLowerCase()==='t'){e.preventDefault();window.pane.newSql()}
 if(e.key.toLowerCase()==='w'){e.preventDefault();window.pane.close()}
});
document.addEventListener('click',e=>{
 const link=e.target.closest('a[href^="#/"]');
 if(!link||!S.mysql)return;
 const [db,table]=link.hash.slice(2).split('/').map(decodeURIComponent);
 if(link.matches('.fk-link'))return;
 if(!table&&(p.sql||p.table||(db||null)!==S.db)){
   e.preventDefault();e.stopPropagation();window.pane.database(db);return
 }
 if(table&&(table!==S.table||db!==S.db||S.tab==='sql')){
   e.preventDefault();e.stopPropagation();window.pane.table(db,table);
 }
},true);
if(p.engine==='mysql'){
 S.mysql=true;initNavigation();
 S.sideFilter=window.pane.side?.filter||'';
 S.pendingQ=p.search?.q;S.pendingFilter=p.search?.filter;
 history.replaceState(null,'',hashFor(p.db,p.table));
 if(p.sql)S.pendingTab='sql';else if(p.view)S.pendingTab=p.view;
 await route();
}else await explorer(p.engine,p.name,p.version);
sidebar.scrollTop=window.pane.side?.scroll||0;
window.pane.ready();
