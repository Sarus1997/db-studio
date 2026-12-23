import {el,dialog,toast} from '../core/dom.js';
export function layout(b,db,table,columns){
 const key='lab.columns.'+JSON.stringify([window.pane.config.scope,db,table]);
 const names=columns.map(c=>c.name);
 if(b.layout!==key){
  b.layout=key;let p={};
  try{p=JSON.parse(localStorage.getItem(key))||{}}catch{}
  b.widths=Object.assign(Object.create(null),p.widths);
  b.order=Array.from(new Set([...(p.order||[]),...names])).filter(c=>names.includes(c));
  b.frozen=p.frozen;
  b.multi=(p.multi||[]).filter(x=>names.includes(x.col)&&['asc','desc'].includes(x.dir));
  b.hiddenCols=p.hiddenCols||[];
  b.keyOrder=p.keyOrder||null;
  if([10,25,50,100,250,500].includes(p.limit))b.limit=p.limit;
 }
 const save=()=>{try{localStorage.setItem(key,JSON.stringify(Object.fromEntries(['widths','order','frozen','multi','hiddenCols','keyOrder','limit'].map(k=>[k,b[k]]))))}catch{toast('Column settings unavailable',true)}};
 const order=cols=>cols.sort((a,c)=>a===b.frozen?-1:c===b.frozen?1:b.order.indexOf(a)-b.order.indexOf(c));
 function decorate(grid,cols,reload){
  let moving;
  const headers=grid.querySelectorAll('thead th:not(.act)');
  headers.forEach((h,i)=>{
   const col=cols[i],index=b.multi.findIndex(x=>x.col===col);
   if(index>=0)h.append(el('small',{},(b.multi[index].dir==='asc'?' ↑':' ↓')+(index+1)));
   h.title='Shift + click · Sort  /  Right click · Freeze  /  Drag · Move';
   const cells=[h,...Array.from(grid.querySelectorAll('tbody tr'),r=>r.cells[h.cellIndex])];
   function width(n){
    n=Math.min(1400,Math.max(68,n));
    for(const c of cells)c.style.cssText+=';width:'+n+'px;min-width:'+n+'px;max-width:'+n+'px;overflow:hidden;text-overflow:ellipsis;';
    b.widths[col]=n;
   }
   if(b.widths[col])width(b.widths[col]);
   if(col===b.frozen)cells.forEach(c=>c.classList.add('frozen'));
   h.draggable=true;
   h.ondragstart=e=>{moving=col;e.dataTransfer.setData('text/plain',col)};
   h.ondragover=e=>e.preventDefault();
   h.ondrop=e=>{
    e.preventDefault();if(!moving||moving===col)return;
    const pos=b.order.indexOf(col);b.order.splice(b.order.indexOf(moving),1);b.order.splice(pos,0,moving);moving=null;reload();
   };
   h.oncontextmenu=e=>{
    e.preventDefault();
    const dlg=dialog(col,el('div',{class:'bar'},el('button',{onclick:()=>{b.frozen=col===b.frozen?null:col;dlg.close();reload()}},col===b.frozen?'Unfreeze':'Freeze Column'),
     el('button',{onclick:()=>{b.widths=Object.create(null);b.order=names.slice();b.frozen=null;b.multi=[];b.keyOrder=null;b.hiddenCols=[];dlg.close();reload()}},'Reset layout')));
   };
   const grip=el('span',{class:'col-grip'});h.append(grip);
   let start,w;
   grip.onpointerdown=e=>{e.preventDefault();h.draggable=false;grip.setPointerCapture(e.pointerId);start=e.clientX;w=h.offsetWidth};
   grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))width(w+e.clientX-start)};
   grip.onlostpointercapture=()=>{save();h.draggable=true};
   h.classList.add('movable');
  });
  if(b.q.trim()){
   const needle=b.q.trim().toLowerCase();
   for(const td of grid.querySelectorAll('tbody td:not(.act)')){
    const text=td.firstChild;
    if(text?.nodeType!==3)continue;
    const value=text.data,at=value.toLowerCase().indexOf(needle);
    if(at>=0)text.replaceWith(value.slice(0,at),el('mark',{},value.slice(at,at+needle.length)),value.slice(at+needle.length));
   }
  }
 }
 return {order,save,decorate};
}
