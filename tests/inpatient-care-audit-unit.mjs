// Read-only regression test for the 2026-11-29 inpatient/night-care audit.
// Run: node tests/inpatient-care-audit-unit.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const owner=readFileSync(new URL('../owner.html',import.meta.url),'utf8');
const hospital=readFileSync(new URL('../hospital.html',import.meta.url),'utf8');
const worker=readFileSync(new URL('../worker.js',import.meta.url),'utf8');

const hospitalList = source => JSON.parse(source.match(/const HOSPITALS=(\[[^\n]*\]);/)[1]);
const a = hospitalList(owner), b = hospitalList(hospital);
assert.equal(a.length, 62);
assert.equal(new Set(a.map(x=>x.id)).size, 62);
assert.deepEqual(a.map(x=>x.id), b.map(x=>x.id));
for (const [i, row] of a.entries()) {
  for (const field of ['id','name','is24','emergency24','outpatientPause','weeklySchedule','careFields','exoticInpatientCare']) {
    assert.deepEqual(row[field], b[i][field], row.id + ': ' + field);
  }
}
for (const [name, source] of [['OWNER_HTML',owner],['HOSPITAL_HTML',hospital]]) {
  const embedded = worker.match(new RegExp('^const '+name+'\\s*=\\s*("(?:[^"\\\\]|\\\\.)*");','m'));
  assert.ok(embedded, name);
  assert.equal(JSON.parse(embedded[1]), source, name + ' out of sync');
}
const audit = owner.match(/const ZENO_CARE_ZENO_CHECKED=(\{[\s\S]*?\n\});/)[1];
assert.equal(audit, hospital.match(/const HI_CARE_RESEARCH=(\{[\s\S]*?\n\});/)[1]);
assert.equal(audit, worker.match(/const PUBLIC_CARE_RESEARCH=(\{[\s\S]*?\n\});/)[1], 'public API research out of sync');
const start = owner.indexOf('const ZENO_CARE_ZENO_CHECKED=');
const end = owner.indexOf('function zenoCareDate',start);
assert.ok(start>=0 && end>start);
const state = {hospitalCare:{}};
const {profile,matches} = new Function('state',owner.match(/const CLINIC_CARE_FIELDS=[^\n]+/)[0]+'\n'+owner.slice(start,end)+'\nreturn {profile:zenoCareProfile,matches:zenoCareMatches};')(state);
const ids = filters => a.filter(x=>matches(x,filters)).map(x=>x.id).sort();
const expected = {
 '입원 가능':['soo','naeum','tnd','pub006','pub016','pub027','pub034','pub038','pub056','pub028','cj24','pub007'],
 '고양이 분리 입원실':['naeum','pub006','pub016','pub028'],
 '야간 수의사 상주':['naeum','cj24','pub007','pub016','pub038'],
 '야간 테크니션 상주':['pub007','pub016','pub038'],
 '24시간 응급진료':['pub007','pub016','pub027'],
 '24시간 입원 관리':['pub038','naeum'],
 '중환자 집중 관리':['pub038','naeum'],
};
for (const [label,expectedIds] of Object.entries(expected)) assert.deepEqual(ids([label]),expectedIds.sort(),label);
assert.deepEqual(ids(['야간 수의사 상주','야간 테크니션 상주','24시간 응급진료']),['pub007','pub016']);
const get=id=>a.find(x=>x.id===id);
assert.equal(profile(get('naeum')).outpatient24.value,'unavailable');
assert.equal(profile(get('naeum')).nightStaff.value,'unknown');
assert.equal(profile(get('cj24')).nightStaff.value,'none');
assert.equal(profile(get('soo')).nightVet.value,'unknown');
assert.equal(profile(get('pub028')).catWard.value,'operated');
assert.equal(profile(get('pub028')).nightVet.value,'none');
assert.equal(profile(get('pub028')).catExamRoom.value,'available');
assert.equal(profile(get('pub028')).care24.value,'unknown');
assert.equal(profile(get('naeum')).icu.value,'unknown');
assert.equal(profile(get('pub038')).catWard.value,'unknown');
assert.equal(profile(get('pub007')).catWard.value,'unknown');
assert.equal(profile(get('pub016')).nightSurgery.value,'unknown');
state.hospitalCare.soo={nightVet:'resident',care24:'available'};
assert.equal(profile(get('soo')).nightVet.value,'resident');
assert.equal(profile(get('soo')).care24.value,'unknown','conflicting hospital report requires review');
assert.ok(!ids(['24시간 입원 관리']).includes('soo'));
state.hospitalCare.cj24={nightStaff:'resident'};
assert.equal(profile(get('cj24')).nightStaff.value,'unknown');
assert.ok(!ids(['야간 테크니션 상주']).includes('cj24'));
console.log('PASS: embedded HTML, clinic identities/care fields, six filters, combined filters, unknown and conflict handling');
