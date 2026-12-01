'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const R=require('../js/analysis/roles.js');const B=require('../js/analysis/balance.js');
const { raw, fake } = require('./helpers/addendum-fixtures.cjs');
const rental=`LEAVE AND LICENCE
Between [NAME_1] (hereinafter referred to as the "Landlord") and [NAME_2] (hereinafter referred to as the "Tenant").
1. The Tenant shall pay the rent on the first day of each month.
2. The Tenant shall pay a penalty of Rs 500 for every week of delay.
3. The Landlord reserves the right to revise the rent.
4. The Landlord may at any time enter the flat.
5. The Tenant agrees to indemnify the Landlord against all claims.
6. The total liability of the Landlord is limited to Rs 1,000.
7. Rent must be paid in advance.`;
test('validate accepts the shipped roles file and rejects a missing family',()=>{R.validate(raw.roles);const bad=JSON.parse(JSON.stringify(raw.roles));delete bad.families.penalty;assert.throws(()=>R.validate(bad));});
test('detect finds both rental roles and the labels the document defines',()=>{
  const d=R.detect(fake(rental,'rental'),raw.roles);
  assert.deepEqual(d.identified.sort(),['landlord','tenant']);
  assert.deepEqual(d.roles.find(r=>r.id==='tenant').defined,['Tenant']);
  assert.equal(d.mutual,false);
});
test('a label that follows a placeholder goes to the one role without a definition',()=>{
  const t='Agreement between [NAME_1] (the Studio) and [NAME_2] (the Client). The Client shall pay.';
  const d=R.detect(fake(t,'vendor'),raw.roles);
  assert.deepEqual(d.roles.find(r=>r.id==='vendor').defined,['Studio']);
});
test('mentions expand "each party" to every role and do not double count',()=>{
  const t='Each party shall keep it secret. The Receiving Party shall pay.';
  const d=R.detect(fake(t,'nda'),raw.roles);
  assert.equal(d.mutual,true);
  const ms=R.mentions(t,0,t.length,d);
  assert.equal(ms.filter(m=>m.role==='*').length,1);
  assert.deepEqual(R.subjectBefore(ms,15,d).sort(),['disclosing','receiving']);
});
test('a document with one role cannot be computed',()=>{
  const r=B.analyse(fake('The Tenant shall pay rent.','rental'),raw.roles,{});
  assert.equal(r.status,'cannot_compute');assert.match(r.reason,/two parties/);
});
test('unknown type cannot be computed',()=>{assert.equal(B.analyse(fake('x','unsure'),raw.roles,{}).status,'cannot_compute');});
test('counts per role, penalties also count as obligations',()=>{
  const r=B.analyse(fake(rental,'rental'),raw.roles,{});
  assert.deepEqual(r.counts.tenant,{obligations:3,penalties:1,discretions:0});
  assert.deepEqual(r.counts.landlord,{obligations:0,penalties:0,discretions:2});
  assert.equal(r.unattributed.length,1);
  assert.equal(r.unattributed[0].category,'obligation');
});
test('indemnity and liability cap are flagged with roles',()=>{
  const r=B.analyse(fake(rental,'rental'),raw.roles,{});
  assert.equal(r.indemnity.length,1);assert.deepEqual(r.indemnity[0].by,['tenant']);assert.equal(r.indemnity[0].for,'landlord');
  assert.deepEqual(r.liabilityCap[0].limits,['landlord']);
  assert.ok(B.exportLines(r).some(l=>/Indemnity clause by Tenant for Landlord: worth checking/.test(l)));
});
test('every count drills down to clause spans inside the text',()=>{
  const res=fake(rental,'rental');const r=B.analyse(res,raw.roles,{});
  assert.equal(r.spans.obligations.tenant.length,r.counts.tenant.obligations);
  r.spans.discretions.landlord.forEach(s=>assert.ok(res.clauses.some(c=>c.start===s.start&&c.end===s.end)));
});
test('Your side flips the tilt wording and the first role is the default',()=>{
  const t=rental+'\n8. The Landlord reserves the right to end this licence.\n9. The Landlord may without notice change the rules.';
  const a=B.analyse(fake(t,'rental'),raw.roles,{});
  assert.equal(a.yourSide,'tenant');
  assert.equal(a.tilt.result,'against_user');assert.match(a.tilt.text,/Tilted against you: 5 vs 0/);
  const l=B.analyse(fake(t,'rental'),raw.roles,{yourSide:'landlord'});
  assert.equal(l.tilt.result,'for_user');assert.match(l.tilt.text,/in your favour: 5 vs 0/);
  assert.equal(B.analyse(fake(t,'rental'),raw.roles,{yourSide:'nonsense'}).yourSide,'tenant');
});
test('small differences read as roughly balanced',()=>{
  assert.equal(B.tiltOf({a:{penalties:1,discretions:0},b:{penalties:0,discretions:1}},'a','b').result,'balanced');
  assert.equal(B.tiltOf({a:{penalties:3,discretions:0},b:{penalties:0,discretions:0}},'a','b').text,'Tilted against you: 3 vs 0');
});
test('a mutual NDA is marked mutual and "each party" counts for both',()=>{
  const t='Between the Disclosing Party and the Receiving Party.\n1. Each party shall keep the other information secret.\n2. The total liability of each party is limited to Rs 10,00,000.';
  const r=B.analyse(fake(t,'nda'),raw.roles,{});
  assert.equal(r.mutual,true);assert.equal(r.counts.receiving.obligations,1);assert.equal(r.counts.disclosing.obligations,1);
  assert.deepEqual(r.liabilityCap[0].limits.sort(),['disclosing','receiving']);
});
test('export lines carry no document text',()=>{
  const r=B.analyse(fake(rental,'rental'),raw.roles,{});
  B.exportLines(r).forEach(l=>assert.ok(!/\[NAME_|first day|Rs \d/.test(l),l));
});
