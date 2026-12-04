// ZENO 기기 기록 → 체험 계정 이전(PR #378) 서버 흐름 자동 테스트
// - worker.js를 wrangler dev --local로 띄우고, 로컬 D1(임시 폴더)에서만 실행합니다.
// - 운영 데이터베이스(--remote)에는 접속하지 않습니다.
// - 비밀번호·비밀키는 테스트 전용 가짜 값이며 실제 값과 무관합니다.
// 실행: node tests/guest-profile-move-flow.mjs
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {webcrypto as crypto} from 'node:crypto';

const PORT = Number(process.env.ZENO_TEST_PORT || 8798);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'zeno-test-only-secret-not-production';
const PINS = {soo: 'soo-test-pin', naeum: 'naeum-test-pin', pub045: 'tplus-test-pin'};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-d1-test-'));
const WRANGLER = path.join(ROOT, 'node_modules', '.bin', 'wrangler');

// ---------- helpers ----------
const results = [];
let current = null;
async function check(no, title, fn) {
  current = {no, title, ok: true, notes: []};
  try { await fn(); } catch (err) { current.ok = false; current.notes.push(err.message); }
  results.push(current);
  console.log(`${current.ok ? 'PASS' : 'FAIL'}  ${no}. ${title}${current.ok ? '' : '\n      → ' + current.notes.join('\n      → ')}`);
}
function expect(cond, message) { if (!cond) throw new Error(message); }

async function api(method, url, {token, body} = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: {'content-type': 'application/json', ...(token ? {authorization: 'Bearer ' + token} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return {status: res.status, data};
}

// KST 기준 날짜 (예약 검증이 +09:00 기준)
function kstDate(daysAhead) {
  return new Date(Date.now() + 9 * 3600e3 + daysAhead * 86400e3).toISOString().slice(0, 10);
}

function bookingBody(hospitalId, petName) {
  return {
    hospitalId, petName, species: '고양이', service: '일반 진료',
    date: kstDate(2), time: '10:00', note: '자동 테스트 예약',
    ownerPhone: '01012345678', visitType: '첫 방문',
  };
}

const b64 = bytes => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
async function signToken(payload, secret) {
  const p = b64(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  return p + '.' + b64(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(p))));
}

const findBooking = (list, id) => (list || []).find(b => b.id === id);

// ---------- local server ----------
function run(cmd, args) {
  const r = spawnSync(cmd, args, {cwd: ROOT, encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} 실패\n${r.stdout}\n${r.stderr}`);
}

let server;
async function startServer() {
  // 로컬 D1에만 스키마 적용
  run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--local', '--persist-to', PERSIST, '--file=schema.sql']);
  const vars = [['SESSION_SECRET', SECRET], ['HOSPITAL_SOO_PIN', PINS.soo], ['HOSPITAL_NAEUM_PIN', PINS.naeum], ['HOSPITAL_TPLUS_PIN', PINS.pub045]]
    .flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  server = spawn(WRANGLER, ['dev', '--local', '--persist-to', PERSIST, '--ip', '127.0.0.1', '--port', String(PORT), ...vars],
    {cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let log = '';
  server.stdout.on('data', d => { log += d; });
  server.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    try {
      const r = await api('GET', '/api/ping');
      if (r.status === 200 && r.data?.connected) return;
    } catch {}
  }
  throw new Error('로컬 서버가 시작되지 않았습니다.\n' + log.slice(-3000));
}
function stopServer() {
  if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} }
  fs.rmSync(PERSIST, {recursive: true, force: true});
}


const PNG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const guest = async () => (await api('POST', '/api/auth/guest', {body: {}})).data;
const merge = (t, body) => api('POST', '/api/profile/merge-device', {token: t, body});
const boot = async t => (await api('GET', '/api/bootstrap', {token: t})).data;

async function main() {
  await startServer();
  console.log('로컬 서버 준비 완료 (로컬 D1 전용)\n');
  let G;
  await check(1, '계정 기록 우선·기기 중복 id 제거·연결 안 된 기록은 건너뜀(완료 아님)', async () => {
    G = await guest();
    await api('PUT', '/api/profile', {token: G.token, body: {pets: [{id: 'p1', name: '계정노아', species: '고양이'}], records: [{id: 'r1', petId: 'p1', kind: '검진', date: '2026-12-01', memo: '계정 기록'}], favorites: ['soo']}});
    const r = await merge(G.token, {
      pets: [{id: 'p1', name: '기기노아', species: '고양이'}, {id: 'p2', name: '두삼', species: '고양이'}, {id: 'p2', name: '두삼중복', species: '고양이'}],
      records: [{id: 'r1', petId: 'p1', memo: '기기에서 바뀐 기록'}, {id: 'r2', petId: 'p2', memo: '두삼 기록'}, {id: 'r2', petId: 'p2', memo: '중복'}, {id: 'r3', petId: 'ghost', memo: '아이 없는 기록'}],
      favorites: ['soo', 'naeum'],
    });
    expect(r.status === 200 && r.data.saved, '병합 실패: ' + JSON.stringify(r));
    const p = r.data.profile;
    expect(p.pets.length === 2 && p.pets[0].name === '계정노아' && p.pets[1].name === '두삼', '아이 병합 이상: ' + JSON.stringify(p.pets));
    expect(p.records.length === 2 && p.records[0].memo === '계정 기록' && p.records[1].memo === '두삼 기록', '기록 병합 이상: ' + JSON.stringify(p.records));
    expect(JSON.stringify(p.favorites) === '["soo","naeum"]', '병원 병합 이상');
    expect(r.data.complete === false && r.data.skipped.records.includes('r3'), '연결 안 된 기록을 완료 처리함');
    const again = await merge(G.token, {pets: [{id: 'p2', name: '두삼'}], records: [{id: 'r2', petId: 'p2', memo: '두삼 기록'}], favorites: []});
    expect(again.status === 200 && again.data.saved === false && again.data.complete === true, '재실행 시 중복 저장');
  });
  await check(2, '정식 계정·다른 계정 보호', async () => {
    const reg = await api('POST', '/api/auth/register', {body: {username: 'move_member', password: 'test-password-1', displayName: '정식회원'}});
    expect(reg.status === 200 || reg.status === 201, '가입 실패: ' + JSON.stringify(reg));
    const r = await merge(reg.data.token, {pets: [{id: 'x1', name: '섞이면 안 됨'}], records: [], favorites: []});
    expect(r.status === 409, '정식 계정에 기기 기록 병합 허용: ' + r.status);
    const other = await guest();
    const b = await boot(other.token);
    expect((b.profile?.pets || []).length === 0, '다른 체험 계정에 기록 노출');
    expect((await merge('', {pets: [], records: [], favorites: []})).status === 401, '토큰 없이 병합 허용');
  });
  await check(3, '동시 저장: 병합끼리 동시에 실행돼도 기록이 사라지지 않음', async () => {
    const C = await guest();
    const reqs = Array.from({length: 6}, (_, i) => merge(C.token, {pets: [{id: 'c' + i, name: '동시' + i}], records: [], favorites: []}));
    const out = await Promise.all(reqs);
    const fails = out.filter(r => r.status !== 200);
    const b = await boot(C.token);
    const ids = (b.profile?.pets || []).map(p => p.id).sort();
    const okCount = out.length - fails.length;
    expect(ids.length === okCount, `성공 ${okCount}건인데 저장된 아이 ${ids.length}마리: ` + ids.join(','));
    expect(fails.every(r => r.status === 409), '충돌 외 오류: ' + JSON.stringify(fails));
    const retry = await merge(C.token, {pets: Array.from({length: 6}, (_, i) => ({id: 'c' + i, name: '동시' + i})), records: [], favorites: []});
    expect(retry.status === 200 && retry.data.profile.pets.length === 6, '재시도 후 누락');
  });
  await check(4, '저장 한도 초과분은 건너뛰고 완료 처리 안 함', async () => {
    const L = await guest();
    const pets = Array.from({length: 19}, (_, i) => ({id: 'a' + i, name: '아이' + i}));
    await api('PUT', '/api/profile', {token: L.token, body: {pets, records: [], favorites: []}});
    const r = await merge(L.token, {pets: [{id: 'n1', name: '새1'}, {id: 'n2', name: '새2'}, {id: 'n3', name: '새3'}], records: [{id: 'nr1', petId: 'n1', memo: '새1 기록'}, {id: 'nr3', petId: 'n3', memo: '새3 기록'}], favorites: []});
    expect(r.status === 200, '병합 실패');
    expect(r.data.profile.pets.length === 20 && r.data.skipped.pets.length === 2, '아이 한도 처리 이상');
    expect(r.data.profile.records.length === 1 && r.data.skipped.records.includes('nr3'), '등록 안 된 아이 기록이 들어감');
    expect(r.data.complete === false, '한도 초과를 완료 처리함');
  });
  await check(5, '사진: 계정에 있는 사진은 덮어쓰지 않고, 없는 사진만 저장', async () => {
    const put = (id, body) => api('PUT', '/api/pet-photos/' + id, {token: G.token, body});
    expect((await put('p1', {image: PNG_A})).status === 200, '기존 방식 사진 저장 실패');
    const keep = await put('p1', {image: PNG_B, onlyIfMissing: true});
    expect(keep.status === 200 && keep.data.saved === false, '기존 사진 덮어씀: ' + JSON.stringify(keep));
    const add = await put('p2', {image: PNG_B, onlyIfMissing: true});
    expect(add.status === 200 && add.data.saved === true, '없는 사진 저장 실패');
    const b = await boot(G.token);
    expect(b.petPhotos.p1 === PNG_A && b.petPhotos.p2 === PNG_B, '사진 상태 이상');
  });
  await check(6, '회원가입 전환: ownerId·옮긴 기록·사진 유지, 이후 병합 차단', async () => {
    const c = await api('POST', '/api/auth/claim', {token: G.token, body: {username: 'moved_owner', password: 'test-password-9', displayName: '옮긴보호자'}});
    expect(c.status === 200 && c.data.owner.id === G.owner.id, '전환 실패: ' + JSON.stringify(c));
    const b = await boot(c.data.token);
    expect(b.profile.pets.length === 2 && b.profile.records.length === 2 && b.petPhotos.p2 === PNG_B, '전환 후 기록 이상');
    expect((await merge(c.data.token, {pets: [{id: 'z', name: '추가'}], records: [], favorites: []})).status === 409, '전환 후 병합 허용');
  });
  await check(7, '병합과 회원가입 동시 실행: 전환된 계정에는 병합 저장 안 됨(저장 순간 체험 계정 확인)', async () => {
    for (let i = 0; i < 6; i++) {
      const g = await guest();
      const [m, c] = await Promise.all([
        merge(g.token, {pets: [{id: 'race', name: '경쟁'}], records: [], favorites: []}),
        api('POST', '/api/auth/claim', {token: g.token, body: {username: 'race_owner_' + i, password: 'test-password-9', displayName: '경쟁보호자'}}),
      ]);
      expect(c.status === 200 && c.data.owner.id === g.owner.id, '회원가입 실패: ' + JSON.stringify(c));
      expect(m.status === 200 || m.status === 409, '예상 밖 응답: ' + m.status);
      const b = await boot(c.data.token);
      const has = (b.profile?.pets || []).some(p => p.id === 'race');
      expect(has === (m.status === 200 && m.data.saved === true), `병합 응답(${m.status})과 저장 상태(${has}) 불일치`);
      expect((await merge(c.data.token, {pets: [{id: 'late', name: '늦게'}], records: [], favorites: []})).status === 409, '전환 후 병합 허용');
    }
  });
  await check(8, '용량 55,000자: 아이·병원·기록 모두 한도 안에서만 추가', async () => {
    const V = await guest();
    const big = Array.from({length: 53}, (_, i) => ({id: 'b' + i, petId: 'v1', kind: '메모', date: '2026-12-01', memo: '가'.repeat(990)}));
    const put = await api('PUT', '/api/profile', {token: V.token, body: {pets: [{id: 'v1', name: '큰기록'}], records: [], favorites: []}});
    expect(put.status === 200, '준비 실패');
    let r;
    for (let i = 0; i < 53; i += 13) {
      r = await merge(V.token, {pets: [], records: big.slice(i, i + 13), favorites: []});
      expect(r.status === 200, '기록 채우기 실패: ' + r.status);
    }
    const before = JSON.stringify(r.data.profile).length;
    const pets = Array.from({length: 15}, (_, i) => ({id: 'vp' + i, name: '이름이긴아이'.repeat(5).slice(0, 35), species: '고양이고양이', age: '12살', weight: '5kg'}));
    const favs = ['soo', 'naeum', 'pub045', 'pub001', 'pub002'];
    r = await merge(V.token, {pets, records: [], favorites: favs});
    expect(r.status === 200, '병합 실패');
    const len = JSON.stringify(r.data.profile).length;
    expect(len <= 55000, '55,000자 초과: ' + len);
    expect(r.data.complete === false && r.data.skipped.pets.length + r.data.skipped.favorites.length > 0, `한도 근처에서 건너뜀 없음(전 ${before}, 후 ${len})`);
    const b = await boot(V.token);
    expect(JSON.stringify(b.profile).length <= 55000, '저장된 프로필 한도 초과');
  });
  await check(9, '요청 60,000바이트 초과는 거부(화면에서 나눠 보내야 함), 원본 계정 기록은 그대로', async () => {
    const W = await guest();
    const recs = Array.from({length: 25}, (_, i) => ({id: 'k' + i, petId: 'w1', memo: '한'.repeat(900)}));
    const r = await merge(W.token, {pets: [{id: 'w1', name: '한글'}], records: recs, favorites: []});
    expect(r.status === 413, '큰 요청이 거부되지 않음: ' + r.status);
    expect(((await boot(W.token)).profile?.pets || []).length === 0, '거부된 요청이 일부 저장됨');
  });
}

let fatal = null;
try { await main(); } catch (err) { fatal = err; }
finally { stopServer(); }
const failed = results.filter(r => !r.ok);
console.log(`\n결과: ${results.length - failed.length}/${results.length} 통과`);
if (fatal) { console.error('테스트 준비 중 오류:', fatal.message); process.exit(1); }
if (results.length !== 9 || failed.length) process.exit(1);
