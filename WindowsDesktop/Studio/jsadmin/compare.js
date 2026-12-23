import {el} from './core/dom.js';
import {qi} from './core/sql-utils.js';
import {send} from './core/bridge.js';
const database=s=>s.current.frame.contentWindow.tabDB?.()||s.database;
const literal=x=>{
 if(x===null)return 'NULL';
 if(typeof x==='object')throw Error('Binary columns are unsupported');
 if(typeof x==='boolean')return x?'1':'0';
 return "CONVERT(X'"+Array.from(new TextEncoder().encode(String(x)),b=>b.toString(16).padStart(2,'0')).join('')+"' USING utf8mb4)";
};
export function compare(s,servers,btn){
 const others=servers.filter(x=>x.engine==='mysql');
 const src=el('input',{value:database(s),placeholder:'Source database'});
 const dst=el('input',{placeholder:'Target database'});
 const target=el('select',{onchange:()=>dst.value=database(others[target.selectedIndex])},others.map(x=>el('option',{selected:x!==s},x.name)));
 dst.value=database(others[target.selectedIndex]);
 const name=el('input',{placeholder:'Table · blank for schema',value:s.current.table||''});
 const out=el('textarea',{rows:12,readOnly:true,style:'width:100%'}),note=el('p');
 async function check(data){
  out.value='';note.textContent='';
  const t=others[target.selectedIndex],a=src.value,b=dst.value,table=name.value;
  if(!a||!b||s===t&&a===b||data&&!table)throw Error('Select different databases and a table for data comparison');
  if(s.tx||t.tx||s.busy||t.busy)throw Error('Commit / Rollback or wait for pending commands');
  const sql=async(session,query)=>(await send('sql',{sql:query,maxRows:5000,complete:true},session.token)).results[0].rows;
  if(!table){
    const catalog=async(session,db)=>{
     const tables=await sql(session,'SHOW FULL TABLES FROM '+qi(db));
     if(tables.length>500)throw Error('Select one table for schemas with over 500 objects');
     const definitions=new Map();
     for(const [name] of tables){
      const ddl=(await sql(session,'SHOW CREATE TABLE '+qi(db)+'.'+qi(name)))[0][1];
      definitions.set(name,ddl.replace(/ AUTO_INCREMENT=\d+/g,''));
     }
     return definitions;
    };
    const source=await catalog(s,a),dest=await catalog(t,b);
    const rows=[];
    for(const [k,v] of source)if(!dest.has(k))rows.push('Source only   '+k);else if(dest.get(k)!==v)rows.push('Different     '+k);
    for(const k of dest.keys())if(!source.has(k))rows.push('Target only   '+k);
    note.textContent=rows.length+' differences · tables / views';
    out.value=rows.join('\n');return;
  }
  const A=qi(a)+'.'+qi(table),B=qi(b)+'.'+qi(table);
  const definition=async(session,ref)=>(await sql(session,'SHOW CREATE TABLE '+ref))[0][1].replace(/ AUTO_INCREMENT=\d+/g,'');
  const [left,right]=await Promise.all([definition(s,A),definition(t,B)]);
  if(!data||left!==right){
    note.textContent=left===right?'Schema matches':'Schema differs · sync disabled';
    out.value=A+'\n'+left+'\n\n'+B+'\n'+right;return;
  }
  const meta=await sql(s,'SHOW FULL COLUMNS FROM '+A);
  if(meta.some(c=>/binary|blob|bit\b|geometry|point|polygon|linestring|year\b/i.test(c[1])))throw Error('Unsupported column types');
  const cols=meta.filter(c=>!/ GENERATED/i.test(c[6])).map(c=>c[0]),keys=meta.filter(c=>c[4]==='PRI').map(c=>c[0]);
  if(!keys.length||keys.some(k=>!cols.includes(k)))throw Error('Primary key required');
  const fields=cols.map(qi).join(', '),select='SELECT '+fields+' FROM ';
  const [from,to]=await Promise.all([sql(s,select+A),sql(t,select+B)]);
  const id=row=>JSON.stringify(keys.map(k=>row[cols.indexOf(k)]));
  const map=new Map(to.map(r=>[id(r),r])),lines=[];
  for(const r of from){
   const old=map.get(id(r));
   if(!old)lines.push('INSERT INTO '+B+' ('+fields+') VALUES ('+r.map(literal).join(', ')+');');
   else{
    map.delete(id(r));
    const set=cols.flatMap((k,i)=>old[i]===r[i]?[]:[qi(k)+'='+literal(r[i])]);
    if(set.length)lines.push('UPDATE '+B+' SET '+set.join(', ')+' WHERE '+cols.map((k,i)=>qi(k)+' <=> '+literal(old[i])).join(' AND ')+' LIMIT 1;');
   }
  }
  note.textContent=lines.length+' INSERT / UPDATE · '+map.size+' target-only rows · no DELETE · review before running';
  out.value=lines.join('\n');
 }
 return [el('h3',{},'Source · '+s.name),src,el('h3',{},'Target'),el('div',{class:'bar'},target,dst,name),
 el('div',{class:'bar'},btn('Schema',()=>check(false)),btn('Data → SQL · ≤ 5,000 rows',()=>check(true))),note,out];
}
