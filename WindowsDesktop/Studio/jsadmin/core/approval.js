const localText=(th,en)=>document.documentElement.lang==='en'?en:th;
import {toast} from './dom.js';
export async function approveSQL(sql){

 const shape=sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|--[^\n]*|\/\*[\s\S]*?\*\//g,'?');
 if(/(^|;)\s*(BEGIN\b|START\s+TRANSACTION|COMMIT\b|ROLLBACK\b|SET\s+(?:SESSION\s+)?AUTOCOMMIT)/i.test(shape)){
    toast(localText('ใช้ปุ่ม Begin, Commit และ Rollback ด้านบนเพื่อควบคุมธุรกรรม',"Use Begin, Commit and Rollback on the toolbar."),true);return false
 }
 if(!/\b(UPDATE|DELETE|DROP|TRUNCATE|ALTER|REPLACE|INSERT|MERGE|GRANT|REVOKE|CREATE)\b/i.test(sql))return true;
 const unfiltered=shape.split(';').some(statement=>{
   let depth=0;
   const outer=Array.from(statement,c=>{
     if(c==='(')depth++;
     if(c===')')depth=Math.max(0,depth-1);
     return depth?' ':c;
   }).join('');
   return /\b(UPDATE|DELETE)\b/i.test(outer)&&!/\bWHERE\b/i.test(outer)
 });
 const p=window.pane;
 const scope=p?.manual()?localText('อยู่ในธุรกรรมของทุกแท็บบนเซิร์ฟเวอร์นี้',"Transaction shared by all tabs on this server."):localText('โหมด Auto • คำสั่งอาจมีผลทันที หากต้องการตรวจทานก่อนให้กดยกเลิกแล้วกด Begin',"Auto mode • Changes can be immediate. Cancel and select Begin to review changes first.");
 let estimate='';
 if(/\b(UPDATE|DELETE|TRUNCATE)\b/i.test(shape)){
  estimate=localText('\nไม่สามารถประมาณจำนวนแถวได้',"\nRow estimate unavailable");
  const simple=/^(?:DELETE\s+FROM|UPDATE|TRUNCATE(?:\s+TABLE)?)\s+((?:[a-zA-Z_]\w*|\x60\w+\x60)(?:\.(?:\w+|\x60\w+\x60))?)(?:\s+SET\s+[\w\x60]+\s*=\s*(?:-?\d+(?:\.\d+)?|NULL|'[^'\\]*'))?(?:\s+(WHERE\s+[\w\x60]+\s*(?:<=|>=|<>|=|<|>)\s*(?:-?\d+(?:\.\d+)?|'[^'\\]*')))?\s*;?$/i.exec(sql.trim());
  if(simple)try{
    const r=await p.request('sql',{sql:'SELECT COUNT(*) FROM '+simple[1]+' '+(simple[2]||''),db:window.tabDB?.()});
    estimate=localText('\nแถวที่ตรงเงื่อนไขขณะตรวจสอบ ≈ ',"\nMatching rows ≈ ")+r.results[0].rows[0][0];
  }catch{}
 }
 return confirm(estimate+'\n'+(unfiltered?localText('ระวัง! UPDATE หรือ DELETE ไม่มี WHERE อาจกระทบทุกแถว\n',"Warning! UPDATE or DELETE without WHERE could affect all rows.\n"):'')+(p?.config.name||'DB Studio')+'\n'+scope+'\n\n'+sql.slice(0,400)+localText('\n\nยืนยันรัน SQL?',"\n\nRun SQL?"));
}
