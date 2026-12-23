const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {S,hashFor} from './core/state.js';
import {colorSession} from './core/profile.js';
import {route,initNavigation,renderMain} from './router.js';
import {explorer} from './explorer.js';
import {el} from './core/dom.js';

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
window.openView=id=>{if(S.mysql && S.tab!==id){S.tab=id;renderMain()}};
document.body.classList.add('pane');
document.querySelector('.app').hidden=false;
colorSession(p);
window.syncResults=action=>{
 if(!S.mysql&&window.reloadTable?.())return;
 if(S.mysql && S.tab==='browse')renderMain();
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
 if(!e.ctrlKey)return;
 if(e.key.toLowerCase()==='t'){e.preventDefault();window.pane.newSql()}
 if(e.key.toLowerCase()==='w'){e.preventDefault();window.pane.close()}
});
document.addEventListener('click',e=>{
 const link=e.target.closest('a[href^="#/"]');
 if(!link||!S.mysql)return;
 const [db,table]=link.hash.slice(2).split('/').map(decodeURIComponent);
 if(!table&&(p.sql||p.table)){
   e.preventDefault();e.stopPropagation();window.pane.database(db);return
 }
 if(table&&(table!==S.table||db!==S.db||S.tab==='sql')){
   e.preventDefault();e.stopPropagation();window.pane.table(db,table);
 }
},true);
if(p.engine==='mysql'){
 S.mysql=true;initNavigation();
 history.replaceState(null,'',hashFor(p.db,p.table));
 if(p.sql)S.pendingTab='sql';else if(p.view)S.pendingTab=p.view;
 await route();
}else await explorer(p.engine,p.name,p.version);
window.showStats();
