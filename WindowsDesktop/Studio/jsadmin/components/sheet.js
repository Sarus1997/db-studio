const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {dialog,el,toast} from '../core/dom.js';
import {rpc} from '../core/bridge.js';

export function parseTSV(text){
 if(text.length>2000000)throw Error(localText('ข้อมูลใหญ่เกินไป กรุณาวางครั้งละไม่เกิน 2 ล้านตัวอักษร',"Paste up to two million characters at a time."));
 const rows=[],row=[];
 let value='',quoted=false;
 text=text.replace(/\r\n?/g,'\n').replace(/\n$/,'');
 for(let i=0;i<text.length;i++){
   const c=text[i];
   if(quoted){
     if(c==='"'&&text[i+1]==='"'){value+='"';i++}
     else if(c==='"')quoted=false;
     else value+=c;
   }else if(c==='"'&&!value)quoted=true;
   else if(c==='\t'||c==='\n'){
     row.push(value);value='';
     if(c==='\n')rows.push(row.splice(0));
   }else value+=c;
 }
 if(quoted)throw Error(localText('ข้อความในคลิปบอร์ดมีเครื่องหมายคำพูดไม่ครบ',"Unclosed quotation mark in clipboard."));
 row.push(value);rows.push(row);
 if(rows.some(r=>r.length!==rows[0].length))throw Error(localText('จำนวนคอลัมน์แต่ละแถวไม่เท่ากัน',"Unequal number of columns."));
 return rows;
}
const encode=x=>/[\n\r\t"]/.test(x)?'"'+String(x).replaceAll('"','""')+'"':String(x??'');
const show=x=>x===null?'NULL':x===''?localText('(ว่าง)',"(empty)"):String(x);
export function sheet(grid,cols,rows,source){
 grid.classList.add('sheet');grid.tabIndex=0;
 const cells=Array.from(grid.querySelectorAll('tbody tr'),r=>[...r.querySelectorAll('td:not(.act)')]);
 if(!cells.length||!cols.length)return;
 grid.setAttribute('aria-label',localText('เลือกเซลล์ด้วยปุ่มลูกศร ใช้ Shift เพื่อเลือกหลายเซลล์',"Arrow keys select cells. Hold Shift to extend."));
 let anchor,focus;
 const total=document.querySelector('.totals');if(total)total.textContent='';
 if(source&&window.pane.manual())cells.forEach((row,i)=>{
   const key=source.key(i);row.forEach((td,j)=>td.classList.toggle('modified',window.pane.changed(source.db,source.table,key,cols[j])));
 });
 grid.addEventListener('contextmenu',e=>{
  if(ignore(e)||!cell(e))return;
  e.preventDefault();
  const td=cell(e),[r,c]=position(td);
  if(!td.classList.contains('range'))select(r,c);
  const edit=()=>{dlg.close();setTimeout(()=>td.dispatchEvent(new MouseEvent('dblclick')),250)};
  const copy=()=>{dlg.close();setTimeout(()=>{grid.focus();document.execCommand('copy')},250)};
  const menu=el('div',{class:'bar'},el('button',{onclick:copy},'Copy'),el('button',{onclick:edit},'Edit'));
  const dlg=dialog(cols[c],menu);
  const text=rows[r][c];
  if(typeof text==='string'&&/^\s*[\[{]/.test(text))menu.append(el('button',{onclick:()=>{dlg.close();tree(text,raw=>{
    select(r,c);const data=new DataTransfer();data.setData('text/plain',encode(raw));grid.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data}));
  })}},'JSON Tree'));
 });
 const cell=e=>e.target.closest('td:not(.act)');
 const position=td=>[td.parentElement.sectionRowIndex,td.cellIndex-td.parentElement.cells.length+cols.length];
 const range=()=>[Math.min(anchor[0],focus[0]),Math.min(anchor[1],focus[1]),Math.max(anchor[0],focus[0]),Math.max(anchor[1],focus[1])];
 function select(r,c,extend=false){
   if(!cells[r]?.[c])return;
   if(!extend||!anchor)anchor=[r,c];
   focus=[r,c];
   const [top,left,bottom,right]=range();
   grid.querySelectorAll('.range,.cursor').forEach(td=>td.classList.remove('range','cursor'));
   for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++)cells[y][x].classList.add('range');
   let sum=0,min=Infinity,max=-Infinity,n=0;
   for(let i=top;i<=bottom;i++)for(let j=left;j<=right;j++){
    const v=rows[i][j];if(v==null||!String(v).trim()||!Number.isFinite(+v))continue;
    sum+=+v;min=Math.min(min,+v);max=Math.max(max,+v);n++;
   }
   if(total)total.textContent=(bottom-top+1)+(top===bottom?' row':' rows')+(n?'  ·  SUM '+Number(sum.toPrecision(12))+'   AVG '+Number((sum/n).toPrecision(10))+'   MIN '+min+'   MAX '+max:'');
   cells[r][c].classList.add('cursor');grid.focus({preventScroll:true});
 }
 const ignore=e=>e.target.closest('input,textarea,button,a,select,[contenteditable]');
 grid.addEventListener('mousedown',e=>{
   if(e.button!==0||ignore(e)||!cell(e))return;
   e.preventDefault();select(...position(cell(e)),e.shiftKey);
 });
 grid.addEventListener('mouseover',e=>{
   if(e.buttons===1&&anchor&&cell(e)&&!ignore(e))select(...position(cell(e)),true);
 });
 grid.addEventListener('keydown',e=>{
   if(ignore(e))return;
   if(!focus)select(0,0);
   let [y,x]=focus;
   const typing=e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.isComposing;
   if(e.key==='Enter'||e.key==='F2'||typing){
     e.preventDefault();
     const current=cells[y][x];
     current.dispatchEvent(new MouseEvent('dblclick'));
     if(typing){
       const editor=current.querySelector('input:not([type=checkbox])')||document.querySelector('dialog[open] textarea');
       if(editor){
         if(editor.disabled)(editor.closest('td,dialog')?.querySelector('input[type=checkbox]:checked'))?.click();
         editor.value=e.key;editor.focus();editor.setSelectionRange(1,1);
       }
     }
     return;
   }
   const delta={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[e.key];
   if(!delta)return;
   e.preventDefault();select(y+delta[0],x+delta[1],e.shiftKey);
   cells[focus[0]][focus[1]].scrollIntoView({block:'nearest',inline:'nearest'});
 });
 grid.addEventListener('copy',e=>{
   if(!anchor||ignore(e))return;
   e.preventDefault();const [y,x,b,r]=range();
   const data=rows.slice(y,b+1).map(row=>row.slice(x,r+1));
   if(data.some(row=>row.some(v=>v&&typeof v==='object')))return toast(localText('ไม่รองรับการคัดลอกไฟล์ไบนารี',"Binary copy unsupported"),true);
   e.clipboardData.setData('text/plain',data.map(row=>row.map(encode).join('\t')).join('\r\n'));
 });
 grid.addEventListener('paste',e=>{
   if(!anchor||ignore(e))return;
   e.preventDefault();
   try{
     if(!source||window.pane.config.readOnly)throw Error(localText('ตารางนี้อ่านอย่างเดียว',"Read-only table"));
     if(!e.clipboardData.types.includes('text/plain'))throw Error(localText('กรุณาคัดลอกข้อความหรือช่วงเซลล์',"Copy text or cells first."));
     const [y,x]=range(),matrix=parseTSV(e.clipboardData.getData('text/plain'));
     if(matrix.length+y>rows.length||matrix[0].length+x>cols.length)throw Error(localText('ข้อมูลเกินขอบเขตแถวหรือคอลัมน์ที่แสดง กรุณาเลือกช่วงใหม่',"Paste exceeds the visible range."));
     const changes=[],diff=[];
     matrix.forEach((line,i)=>{
       const key=source.key(y+i),values=Object.create(null),original=Object.create(null);
       if(Object.values(key).some(k=>k==null||typeof k==='object'))throw Error(localText('Primary Key ไม่สมบูรณ์',"Incomplete primary key"));
       line.forEach((v,j)=>{
         const col=cols[x+j],old=rows[y+i][x+j];
         const meta=source.columns.find(c=>c.name===col);
         if(old!==null&&String(old)===v)return;
         if(!meta||meta.key==='PRI'||/binary|blob|bit|geometry|point|polygon|linestring/i.test(meta.dataType)||/(VIRTUAL|PERSISTENT|STORED) GENERATED/i.test(meta.extra)||old&&typeof old==='object')throw Error(localText('แก้ไขคอลัมน์ ',"Cannot paste into ")+col+localText(' ด้วยการวางไม่ได้'," column"));
         original[col]=old;values[col]=v;
         diff.push({i:y+i,j:x+j,col,old,v,key});
       });
       if(Object.keys(values).length)changes.push({key,values,original});
     });
     if(!diff.length)return toast(localText('ค่าเหมือนเดิม',"No changes"));
     const err=el('p',{class:'error',role:'alert'});
     const apply=el('button',{class:'primary apply-grid',onclick:async()=>{
       if(!grid.isConnected||grid.inert){err.textContent=localText('ผลลัพธ์เปลี่ยนแล้ว กรุณาเลือกใหม่',"Results changed. Select cells again.");return}
       apply.disabled=true;
       try{
         await rpc('grid',{db:source.db,table:source.table,changes});
         for(const d of diff)rows[d.i][d.j]=d.v;
         dlg.close();source.refresh();toast(localText('รอ Commit • ตรวจสอบข้อมูลหรือกด Rollback',"Pending Commit • Review or Rollback"));
       }catch(ex){err.textContent=ex.message;apply.disabled=false}
     }},localText('วางและรอ Commit',"Paste into transaction"));
     const dlg=dialog(localText('ตรวจสอบก่อนวาง · ',"Review paste · ")+source.table,el('div',{class:'sheet-preview'},
       el('p',{},changes.length+localText(' แถว · '," rows · ")+diff.length+localText(' เซลล์'," cells")+(diff.length>100?localText(' (แสดง 100 รายการแรก)'," (first 100 shown)"):'')),
       el('div',{class:'scroll'},el('table',{},el('thead',{},el('tr',{},[localText('คีย์',"Key"),localText('คอลัมน์',"Column"),localText('เดิม',"Before"),localText('ใหม่',"After")].map(h=>el('th',{},h)))),
       el('tbody',{},diff.slice(0,100).map(d=>el('tr',{},[Object.values(d.key).join(' / '),d.col,show(d.old),show(d.v)].map(v=>el('td',{},v))))))),
       el('small',{class:'muted'},localText('ช่องว่างจะเป็นข้อความว่าง • Commit และ Rollback มีผลกับทุกแท็บของการเชื่อมต่อนี้',"Blank cells become empty strings. Commit and Rollback apply to all tabs on this connection.")),err),[apply],true);
   }catch(ex){toast(ex.message,true)}
 });
}

function tree(text,apply){
 try{
  const safeJson=raw=>JSON.parse(raw,(_,v,ctx)=>{
   if(typeof v==='number'&&(!Number.isFinite(v)||Number.isInteger(v)&&!Number.isSafeInteger(v)||ctx?.source&&String(v)!==ctx.source))throw Error('Use text mode to preserve numeric precision');
   return v
  });
  const root={JSON:safeJson(text)},inputs=[];
  function branch(parent,k){
   const value=parent[k];
   if(value&&typeof value==='object')return el('details',{open:true},el('summary',{},k),Object.keys(value).map(name=>branch(value,name)));
   const input=el('input',{value:JSON.stringify(value)});
   inputs.push(()=>parent[k]=safeJson(input.value));
   return el('label',{class:'pref'},k,input)
  }
  const body=el('div',{class:'json-editor'},branch(root,'JSON')),error=el('p',{class:'error'});
  body.append(error);
  const dlg=dialog('JSON Tree',body,[el('button',{onclick:()=>{
   try{inputs.forEach(f=>f());dlg.close();apply(JSON.stringify(root.JSON))}catch(e){error.textContent=e.message}
  }},'Preview')],true)
 }catch(e){toast(e.message,true)}
}