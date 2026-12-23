import {approveSQL} from '../core/approval.js';
import {resultEditor} from '../core/result-editor.js';
import { S, enc, store } from '../core/state.js';
import { KEYWORDS } from '../core/constants.js';
import { t } from '../core/i18n.js';
import { el, put, toast } from '../core/dom.js';
import { api, getSchema, loadDbs, reloadTables, runSql, runSqlMulti } from '../core/api.js';
import { formatSqlText, qi, splitSqlStatements } from '../core/sql-utils.js';
import { showResults } from '../components/data-table.js';
import { attachAutocomplete } from '../components/sql-autocomplete.js';

export const sqlViews = {
  async sql(box) {
    const initial = S.draft || (S.table ? `SELECT * FROM ${qi(S.table)} LIMIT 50;` : S.db ? 'SHOW TABLES;' : 'SHOW DATABASES;');
    S.draft = null;
    const ta = el('textarea', { class: 'sql', rows: 9, spellcheck: 'false', value: initial });
    const changed=()=>ta.dispatchEvent(new Event('input',{bubbles:true}));
    const out = el('div', {});
    const maxRows = el('select', { value: '1000' }, [100, 1000, 5000, 20000].map((n) => el('option', { value: String(n) }, `${n} rows`)));
    const profileCb = el('input', { type: 'checkbox' });
    const hist = el('select', {}), marks = el('select', {});

    const fillHist = () => hist.replaceChildren(
      el('option', { value: '' }, 'History…'),
      ...store.get('history', []).map((h, i) => el('option', { value: String(i) }, h.replace(/\s+/g, ' ').slice(0, 75)))
    );
    const fillMarks = () => marks.replaceChildren(
      el('option', { value: '' }, 'Bookmarks…'),
      ...store.get('bookmarks', []).map((b, i) => el('option', { value: String(i) }, b.name))
    );
    fillHist();
    fillMarks();

    hist.addEventListener('change', () => { const h = store.get('history', [])[Number(hist.value)]; if (h){ta.value=h;changed()} hist.value = ''; });
    marks.addEventListener('change', () => { const b = store.get('bookmarks', [])[Number(marks.value)]; if (b){ta.value=b.sql;changed()} marks.value = ''; });

    const db = S.db;
    let running = false;
    const execute = async (sqlText, label) => {
      if (!sqlText.trim() || running || !box.isConnected || !await approveSQL(sqlText)||running||!box.isConnected) return;
      document.querySelector('.tx-note')?.remove();
      running = true;window.pane.history(label?ta.value:sqlText);
      out.replaceChildren(el('p', { class: 'muted skeleton' }, 'Running…'));
      try {
        let res;
        const profiling=profileCb.checked;
        if (profileCb.checked && !/^\s*EXPLAIN/i.test(sqlText)) {
          const statements = splitSqlStatements(sqlText).map((part) => part.trim()).filter(Boolean);
          const profiledSql = ['SET profiling = 1;', ...statements.map((part) => part + ';'), 'SHOW PROFILE;'].join('\n');
          res = await runSql(profiledSql, db, Number(maxRows.value));
        } else {
          res = await runSqlMulti(sqlText, db, Number(maxRows.value));
        }
        if (!box.isConnected) return;
        showResults(out, res, label || 'result', profiling?null:await resultEditor(sqlText,db,res));
        if(label==='explain'){
          const r=res.results[0],scan=r.rows?.filter(row=>String(row[r.columns.indexOf('type')]).toUpperCase()==='ALL')||[];
          if(scan.length)out.prepend(el('p',{class:'tx-note'},'Full table scan · '+scan.map(row=>row[r.columns.indexOf('table')]).join(', ')+' · Review indexes / WHERE'));
        }
        if(!/password|identified\s+(by|with)|secret|token/i.test(sqlText)) store.set('history', [sqlText, ...store.get('history', []).filter((x) => x !== sqlText)].slice(0, 40));
        fillHist();
        await loadDbs();
        if (box.isConnected && S.db===db) await reloadTables();
      } catch (e) {
        out.replaceChildren(el('p', { class: 'error', role: 'alert' }, e.message));
      } finally { running = false; }
    };

    const run = () => execute(ta.value);
    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
    });

    const words = () => {
      if (S.db && !S.schema) getSchema().catch(() => { });
      const w = KEYWORDS.map((text) => ({ text, kind: 'SQL' }));
      const sc = S.schema;
      if (sc?.tables) {
        const joins=new Map();
        for(const f of sc.fks||[]){
         const key=JSON.stringify([f.t,f.name]);
         if(!joins.has(key))joins.set(key,{target:f.refTable,on:[]});
         joins.get(key).on.push(qi(f.t)+'.'+qi(f.col)+' = '+qi(f.refTable)+'.'+qi(f.refCol));
        }
        for(const {target,on} of joins.values())w.unshift({kind:'FK',text:'JOIN '+qi(target)+' ON '+on.join(' AND ')});

        for (const [tb, info] of Object.entries(sc.tables)) {
          w.push({ text: tb, kind: info.type });
          for (const c of info.columns) w.push({ text: c.name, kind: tb });
        }
      }
      if (!S.db) S.dbs.forEach((d) => w.push({ text: d.name, kind: 'DB' }));
      return w;
    };
    if (S.db) getSchema().catch(() => { });
    const list = attachAutocomplete(ta, words);

    const snippets = S.table ? [
      ['SELECT *', `SELECT * FROM ${qi(S.table)} WHERE 1 LIMIT 50;`],
      ['INSERT', `INSERT INTO ${qi(S.table)} () VALUES ();`],
      ['UPDATE', `UPDATE ${qi(S.table)} SET  WHERE ;`],
      ['DELETE', `DELETE FROM ${qi(S.table)} WHERE ;`],
      ['COUNT', `SELECT COUNT(*) AS total FROM ${qi(S.table)};`],
    ] : S.db ? [
      ['SELECT', 'SELECT * FROM table_name LIMIT 50;'],
      ['SHOW TABLES', 'SHOW TABLE STATUS;'],
    ] : [
      ['SHOW DATABASES', 'SHOW DATABASES;'],
      ['PROCESSLIST', 'SHOW FULL PROCESSLIST;'],
    ];

    const colChips = el('div', { class: 'sql-chips' });
    if (S.table) {
      api(`structure?db=${enc(S.db)}&table=${enc(S.table)}`).then((st) => {
        colChips.replaceChildren(...st.columns.map((c) => el('button', {
          type: 'button',
          class: 'chip',
          onclick: () => { ta.setRangeText(qi(c.name), ta.selectionStart, ta.selectionEnd, 'end');changed();ta.focus(); },
        }, c.name)));
      }).catch(() => { });
    }

    put(box,
      el('div', { class: 'bar' }, el('span', { class: 'muted grow' }, S.db ? `DB: ${S.db}` : t('server')), hist, marks, maxRows),
      el('div', { class: 'sql-chips' }, ...snippets.map(([lbl, code]) => el('button', { type: 'button', class: 'chip', onclick: () => { ta.value = code;changed();ta.focus(); } }, lbl))),
      S.table ? colChips : null,
      ta,
      list,
      el('div', { class: 'bar' },
        el('button', { class: 'primary', onclick: run }, `${t('run')} (Ctrl+Enter)`),
        el('button', { onclick: () => { const first = ta.value.split(';').map((x) => x.trim()).find(Boolean); if (first) execute('EXPLAIN ' + first, 'explain'); } }, 'EXPLAIN'),
        el('button', { onclick: () => { ta.value = formatSqlText(ta.value);changed(); } }, 'Format'),
        el('button', { onclick: () => { ta.value = '';changed();ta.focus(); } }, t('clear')),
        el('label', {}, profileCb, ' Profiling'),
        el('button', {
          onclick: () => {
            const name = prompt('Bookmark name');
            if (name && ta.value.trim()) {
              store.set('bookmarks', [...store.get('bookmarks', []), { name, sql: ta.value }]);
              fillMarks();
              toast('Saved');
            }
          },
        }, '★ Bookmark')),
      out);
  },
};