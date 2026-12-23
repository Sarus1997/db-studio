// Run with node --test Navigation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Catalog,changesCatalog,changesRows } from './Studio/jsadmin/core/catalog.js';

test('Concurrent tabs share requests but retain independent objects',async()=>{
  const server=new Catalog();
  const key=['tables','alpha'];
  let calls=0;
  const load=async()=>{calls++;return [{name:'products'}]};
  const [first,second]=await Promise.all([server.read(key,load),server.read(key,load)]);
  first[0].name='changed';
  assert.equal(second[0].name,'products');
  assert.equal(server.peek(key)[0].name,'products');
  assert.equal(calls,1);
  await server.read(['tables','beta'],load);
  await new Catalog().read(key,load);
  assert.equal(calls,3);
});

test('Failure is retryable and late responses cannot replace a refreshed list',async()=>{
  const server=new Catalog(),key=['databases'];
  await assert.rejects(server.read(key,async()=>{throw Error('temporary failure')}));
  let resolve;
  const first=server.read(key,()=>new Promise(done=>{resolve=done}));
  await Promise.resolve();
  server.clear();
  await server.read(key,()=>['new']);
  resolve(['old']);
  await first;
  assert.deepEqual(server.peek(key),['new']);
});

test('Reads do not invalidate other tabs for keywords in text or identifiers',()=>{
  assert.equal(changesRows("SELECT 'UPDATE products'"),false);
  assert.equal(changesCatalog("SELECT 'a; DROP TABLE x'"),false);
  assert.equal(changesCatalog('/* query */ ALTER TABLE products ADD price INT'),true);
  assert.equal(changesRows('WITH x AS (SELECT 1) UPDATE products SET price=1'),true);
});
