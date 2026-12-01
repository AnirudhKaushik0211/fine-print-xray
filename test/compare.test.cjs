'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const C=require('../js/analysis/compare.js');
const { raw, analyse, fake, rd } = require('./helpers/addendum-fixtures.cjs');
const data=rd('compare.json');
const pair=async(a,b,type,side)=>{const A=await analyse(a,type),B=await analyse(b,type);return C.runSync({A,B,side:side||raw.roles.types[type][0].id,data,roles:raw.roles});};
const kinds=(r)=>r.changes.map(c=>c.kind+':'+c.label);
test('shipped compare.json validates; a bad direction is rejected',()=>{C.validate(data);const bad=JSON.parse(JSON.stringify(data));bad.types.rental.numbers.rent_monthly='up';assert.throws(()=>C.validate(bad));});
test('normalise drops case, punctuation and numbering',()=>{assert.equal(C.normalise('7. The Tenant SHALL keep, the flat clean.'),C.normalise('The tenant shall keep the flat clean'));assert.notEqual(C.normalise('2 months'),C.normalise('3 months'));});
test('exact pass pairs equal clauses; cosmetic edits are neutral; identical clauses are only counted',()=>{
  const A=fake('1. The Tenant shall keep the flat clean.\n2. Rent is due on the 5th.\n3. Water is paid by the Tenant.','rental');
  const B=fake('1. THE TENANT SHALL KEEP THE FLAT CLEAN\n2. Rent is due on the 5th.\n3. Water is paid by the Tenant.','rental');
  const al=C.align(A,B,{});
  assert.equal(al.pairs.filter(p=>p.exact).length,3);
  const r=C.buildChanges(al,A,B,'tenant',data,raw.roles);
  assert.equal(r.unchanged,2);assert.deepEqual(r.changes.map(c=>c.kind+':'+c.label),['cosmetic:neutral']);
});
test('greedy assignment pairs each clause at most once, best score first',()=>{
  const A=fake('The notice period is two months for the licence in writing.\nThe notice period is two months for the licence in writing given by either party.','rental');
  const B=fake('The notice period is three months for the licence in writing given by either party.','rental');
  const al=C.align(A,B,{});
  assert.equal(al.pairs.length,1);assert.equal(al.pairs[0].ai,1);assert.deepEqual(al.removed,[0]);
});
test('moved clauses are detected with the longest increasing subsequence',()=>{
  assert.deepEqual([...C.lis([0,1,5,2,3,4])].sort(),[0,1,3,4,5]);
  const A=fake('Alpha clause one is here today.\nBravo clause two is here today.\nCharlie clause three is here today.\nDelta clause four is here today.','rental');
  const B=fake('Bravo clause two is here today.\nCharlie clause three is here today.\nDelta clause four is here today.\nAlpha clause one is here today.','rental');
  const al=C.align(A,B,{});
  assert.deepEqual(al.pairs.filter(p=>p.moved).map(p=>p.ai),[0]);
});
test('lexical-only mode uses the lexical threshold and reports the mode; model mode blends embeddings',()=>{
  const A=fake('The lock-in period is eleven months from the start date.','rental');
  const B=fake('The lock-in period is twelve months from the start date.','rental');
  assert.equal(C.align(A,B,{}).mode,'rules-only');
  const v=[new Float32Array([1,0])];
  const m=C.align(A,B,{vecsA:v,vecsB:[new Float32Array([0,1])]});
  assert.equal(m.mode,'rules+model');assert.equal(m.pairs.length,0); // orthogonal vectors pull the blended score under 0.45
  assert.equal(C.align(A,B,{vecsA:v,vecsB:v}).pairs.length,1);
});
test('word diff marks inserted and deleted words and respects the cap',()=>{
  const d=C.wordDiff('pay rent in two months','pay rent in three months',400);
  assert.deepEqual(d.map(x=>x.op),['same','del','ins','same']);
  assert.equal(C.wordDiff('a b c','a b c d',2),null);
});
test('rule 2: a number with a better direction decides, and flips with the side',async()=>{
  const a='1. The monthly rent is Rs 30,000.\n2. Either party may end the licence by giving 2 months notice.';
  const b='1. The monthly rent is Rs 32,000.\n2. Either party may end the licence by giving 1 month notice.';
  const t=await pair(a,b,'rental','tenant');
  assert.deepEqual(kinds(t),['changed:unfavourable','changed:favourable']);
  assert.match(t.changes[0].reason,/Monthly rent Rs 30,000 -> Rs 32,000/);
  const l=await pair(a,b,'rental','landlord');
  assert.deepEqual(kinds(l),['changed:favourable','changed:unfavourable']);
});
test('rule 3: a new riskOnly item that burdens your side is unfavourable; the other side is not decided',async()=>{
  const a='1. The Employee joins on 1 July 2026.\n2. The Company shall pay salary monthly.';
  const b=a+'\n3. For 12 months after leaving, the Employee shall not join a competitor of the Company (non-compete).';
  const e=await pair(a,b,'employment','employee');
  assert.deepEqual(kinds(e),['added:unfavourable']);assert.equal(e.changes[0].rule,'riskOnly');
  const c=await pair(a,b,'employment','employer');
  assert.deepEqual(kinds(c),['added:changed - review']);
});
test('rule 3 reverse: a removed riskOnly item is favourable',async()=>{
  const a='1. The Employee joins on 1 July 2026.\n2. For 12 months after leaving, the Employee shall not join a competitor of the Company (non-compete).';
  const r=await pair(a,'1. The Employee joins on 1 July 2026.','employment','employee');
  assert.deepEqual(kinds(r),['removed:favourable']);
});
test('rule 4: a mustState item that benefits your side, removed, is unfavourable; added is favourable',async()=>{
  const withKfs='1. The Lender grants a loan of Rs 3,00,000.\n2. A Key Fact Statement for this loan is attached to this agreement.';
  const without='1. The Lender grants a loan of Rs 3,00,000.';
  assert.deepEqual(kinds(await pair(withKfs,without,'loan','borrower')),['removed:unfavourable']);
  assert.deepEqual(kinds(await pair(without,withKfs,'loan','borrower')),['added:favourable']);
});
test('rule 5: a discretion for the other side added is unfavourable; removed is favourable',async()=>{
  const a='1. The Tenant shall keep the flat clean.';
  const b=a+'\n2. The Landlord may, at its sole discretion, change the rules.';
  assert.deepEqual(kinds(await pair(a,b,'rental','tenant')),['added:unfavourable']);
  assert.deepEqual(kinds(await pair(b,a,'rental','tenant')),['removed:favourable']);
  assert.deepEqual(kinds(await pair(a,b,'rental','landlord')),['added:favourable']);
});
test('rule 6: no rule decides -> changed - review, never a guess',async()=>{
  const r=await pair('1. The Tenant shall keep the flat clean and tidy.\n2. Rent is due on the 5th.','1. The Tenant shall keep the flat clean and tidy at all times.\n2. Rent is due on the 5th.','rental','tenant');
  assert.deepEqual(kinds(r),['changed:changed - review']);assert.equal(r.changes[0].decided,false);
  assert.equal(r.counts.review,1);
});
test('different kinds of document are refused; a B override of the same type allows the compare',async()=>{
  const A=await analyse('1. The monthly rent is Rs 30,000.','rental');
  const B=await analyse('1. The monthly rent is Rs 30,000.','loan');
  const r=C.runSync({A,B,side:'tenant',data,roles:raw.roles});
  assert.equal(r.status,'refused');assert.match(r.reason,/different kinds of document/);
  const B2=await analyse('1. The monthly rent is Rs 30,000.','rental');
  assert.equal(C.runSync({A,B:B2,side:'tenant',data,roles:raw.roles}).status,'ok');
});
test('async run falls back to rules-only without a ready embedder, and uses the model when ready',async()=>{
  const A=await analyse('1. The monthly rent is Rs 30,000.','rental'),B=await analyse('1. The monthly rent is Rs 32,000.','rental');
  const base={A,B,side:'tenant',data,roles:raw.roles};
  assert.equal((await C.run(Object.assign({embedder:{status:'unavailable'}},base))).mode,'rules-only');
  const emb={status:'ready',embed:async(t)=>t.map(()=>new Float32Array([1,0]))};
  assert.equal((await C.run(Object.assign({embedder:emb},base))).mode,'rules+model');
  const bad={status:'ready',embed:async()=>{throw new Error('x');}};
  assert.equal((await C.run(Object.assign({embedder:bad},base))).mode,'rules-only');
});
test('export lines quote both versions from the redacted text and add counts',async()=>{
  const A=await analyse('1. The monthly rent is Rs 30,000 for [NAME_1].','rental'),B=await analyse('1. The monthly rent is Rs 32,000 for [NAME_1].','rental');
  const r=C.runSync({A,B,side:'tenant',data,roles:raw.roles});
  const l=C.exportLines(r,A,B).join('\n');
  assert.match(l,/Version A: "1\. The monthly rent is Rs 30,000 for \[NAME_1\]\."/);assert.match(l,/Version B: ".*32,000/);assert.match(l,/unfavourable 1/);
  assert.equal(r.top.length,1);
});
