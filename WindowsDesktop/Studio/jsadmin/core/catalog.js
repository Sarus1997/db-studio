// One catalog per live connection. Never retain user SQL, rows, or credentials here.
export class Catalog {
  entries = new Map();
  version = 0;
  clear() {
    this.version++;
    this.entries.clear();
  }
  peek(parts) {
    const entry=this.entries.get(JSON.stringify(parts));
    if(entry?.snapshot && entry.expires>Date.now())return structuredClone(entry.snapshot);
  }
  async read(parts, load) {
    const key = JSON.stringify(parts);
    const now = Date.now();
    let entry = this.entries.get(key);
    if (!entry || now >= entry.expires) {
      entry = {expires:Infinity};
      this.entries.set(key, entry);
      entry.value = Promise.resolve().then(load).then(value=>{
        entry.expires=Date.now()+90000;
        // Own the retained data in the shell, independent of the originating iframe.
        const copy=entry.snapshot=structuredClone(value);
        if (this.entries.size>128) {
          for (const [k,item] of this.entries) {
            if (item.expires!==Infinity && item!==entry) this.entries.delete(k);
            if (this.entries.size<=128) break;
          }
        }
        return copy;
      }).catch(error=>{
        if (this.entries.get(key)===entry) this.entries.delete(key);
        throw error;
      });
    }
    return structuredClone(await entry.value);
  }
}

// Only classify successful commands. Ignore strings, quoted identifiers and comments
// so a SELECT containing the word "update" doesn't invalidate another tab.
function statements(sql) {
  return sql.replace(/'(?:''|\\.|[^'\\])*'|"(?:""|\\.|[^"\\])*"|\x60(?:\x60\x60|[^\x60])*\x60|--[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\//g,' ');
}
export function changesRows(sql){
 return /(?:^|;)\s*(?:(?:WITH\b[^;]*?\b)?(?:INSERT|UPDATE|DELETE|REPLACE|MERGE)|TRUNCATE|CALL|EXEC(?:UTE)?)\b/i.test(statements(sql));
}
export function changesCatalog(sql) {
  return /(?:^|;)\s*(?:CREATE|ALTER|DROP|TRUNCATE|RENAME|ATTACH|DETACH|GRANT|REVOKE|CALL|EXEC(?:UTE)?|USE|ANALYZE|OPTIMIZE|REPAIR)\b/i.test(statements(sql));
}
