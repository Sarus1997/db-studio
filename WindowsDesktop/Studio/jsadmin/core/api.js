import { S, enc } from './state.js';
import { splitSqlStatements } from './sql-utils.js';
import { renderSide } from './nav.js';

import {api} from './bridge.js';
export {api,rpc,activate} from './bridge.js';
export const authStatus = () => api('auth/status');

export const authLogout = () => api('auth/logout', {});


export const runSql = (sql, db = S.db, maxRows) => api('sql', { db, sql, maxRows,userQuery:true });

export async function runSqlMulti(sql, db = S.db, maxRows) {
  const parts = splitSqlStatements(sql);
  if (parts.length === 1) return runSql(parts[0], db, maxRows);
  const results = [];
  let totalMs = 0;
  for (const p of parts) {
    const r = await runSql(p, db, maxRows);
    results.push(...r.results);
    totalMs += r.ms;
  }
  return { results, ms: totalMs };
}

export async function loadDbs() {
  S.dbs = await api('databases');
}

export async function reloadTables() {
  const db = S.db;
  if (!db) return;
  const tables = await api('tables?db=' + enc(db));
  if (S.db !== db || !S.auth.authenticated) return;
  S.tables = tables;
  S.schema = null;
  renderSide();
}

const schemaRequests = new Map();
export async function getSchema() {
  const db = S.db;
  if (!db) return null;
  if (S.schema?.db === db) return S.schema;
  if (!schemaRequests.has(db)) {
    const promise = api('schema?db=' + enc(db)).then(data => ({...data,db})).finally(()=>schemaRequests.delete(db));
    schemaRequests.set(db,promise);
  }
  const schema = await schemaRequests.get(db);
  if (S.db === db && S.auth.authenticated) S.schema = schema;
  return schema;
}

export const blobUrlFor = (key) => (col) => (
  `/jsadmin/api/blob?db=${enc(S.db)}&table=${enc(S.table)}&column=${enc(col)}&key=${enc(JSON.stringify(key))}`
);