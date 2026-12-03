// ZENO 체험 계정(로그인 없이 사용) 흐름 자동 테스트
// - worker.js를 wrangler dev --local로 띄우고, 로컬 D1(임시 폴더)에서만 실행합니다.
// - 운영 데이터베이스(--remote)에는 접속하지 않습니다.
// - 비밀번호·비밀키는 테스트 전용 가짜 값이며 실제 값과 무관합니다.
// 실행: node tests/booking-flow.mjs
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {webcrypto as crypto} from 'node:crypto';

const PORT = Number(process.env.ZENO_TEST_PORT || 8797);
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

async function main() {
  await startServer();
  console.log('로컬 서버 준비 완료 (로컬 D1 전용)\n');
  let G, G2;
  await check(1, '체험 계정: 로그인 없이 발급, 아이디 zg_, 비밀번호로 로그인 불가', async () => {
    const r = await api('POST', '/api/auth/guest', {body: {}});
    expect(r.status === 201 && r.data.token && r.data.owner.guest === true, '발급 실패: ' + JSON.stringify(r));
    expect(r.data.owner.username.startsWith('zg_'), '아이디 형식 이상');
    G = r.data;
    const me = await api('GET', '/api/auth/me', {token: G.token});
    expect(me.status === 200 && me.data.owner.guest === true, '/api/auth/me 체험 표시 없음');
    const login = await api('POST', '/api/auth/login', {body: {username: G.owner.username, password: 'guest-no-password:xxxxxxxx'}});
    expect(login.status === 401, '체험 계정 비밀번호 로그인 허용');
    const reg = await api('POST', '/api/auth/register', {body: {username: 'zg_fake_user', password: 'test-password-1', displayName: '가짜'}});
    expect(reg.status === 400, 'zg_ 아이디 직접 가입 허용');
    G2 = (await api('POST', '/api/auth/guest', {body: {}})).data;
    expect(G2.owner.id !== G.owner.id, '체험 계정이 서로 같음');
  });
  await check(2, '체험 계정으로 반려동물 저장·예약·PASS·커뮤니티 사용', async () => {
    const pets = {pets: [{id: 'p1', name: '노아', species: '고양이', age: '3', weight: '4'}], records: [], favorites: []};
    expect((await api('PUT', '/api/profile', {token: G.token, body: pets})).status === 200, '반려동물 저장 실패');
    const b = await api('POST', '/api/bookings', {token: G.token, body: bookingBody('naeum', '노아')});
    expect(b.status === 201 || b.status === 200, '예약 실패: ' + JSON.stringify(b));
    const boot = await api('GET', '/api/bootstrap', {token: G.token});
    expect(boot.data?.bookings?.length === 1, '내 예약 표시 안 됨');
    const other = await api('GET', '/api/bootstrap', {token: G2.token});
    expect((other.data?.bookings || []).length === 0, '다른 체험 계정에 예약 노출');
    const pass = await api('POST', '/api/pass/start', {token: G.token, body: {agree: true}});
    expect(pass.status === 200 && pass.data.pass.active, 'PASS 시작 실패');
    const prof = await api('PUT', '/api/community/profile', {token: G.token, body: {nickname: '체험노아맘'}});
    expect(prof.status === 200, '커뮤니티 닉네임 실패: ' + JSON.stringify(prof));
    const join = await api('POST', '/api/community/rooms/cat/join', {token: G.token});
    expect(join.status === 200, '커뮤니티 참여 실패: ' + JSON.stringify(join));
  });
  await check(3, '회원가입 전환: 기록 유지, 이후 체험 표시 해제, 중복 전환 불가', async () => {
    const c = await api('POST', '/api/auth/claim', {token: G.token, body: {username: 'noah_owner', password: 'test-password-9', displayName: '도연테스트'}});
    expect(c.status === 200 && c.data.owner.guest === false && c.data.recoveryCode, '전환 실패: ' + JSON.stringify(c));
    expect(c.data.owner.id === G.owner.id, '계정 id가 바뀜');
    const boot = await api('GET', '/api/bootstrap', {token: c.data.token});
    expect(boot.data?.bookings?.length === 1, '전환 후 예약 사라짐');
    const login = await api('POST', '/api/auth/login', {body: {username: 'noah_owner', password: 'test-password-9'}});
    expect(login.status === 200, '전환한 아이디로 로그인 불가');
    const again = await api('POST', '/api/auth/claim', {token: c.data.token, body: {username: 'noah_owner2', password: 'test-password-9', displayName: '다시'}});
    expect(again.status === 409, '정식 계정 재전환 허용');
    const dup = await api('POST', '/api/auth/claim', {token: G2.token, body: {username: 'noah_owner', password: 'test-password-9', displayName: '중복'}});
    expect(dup.status === 409, '중복 아이디 전환 허용');
  });
  await check(4, '체험 계정 생성 제한: 같은 IP 1시간 60개', async () => {
    let last = 0;
    for (let i = 0; i < 60; i++) last = (await api('POST', '/api/auth/guest', {body: {}})).status;
    expect(last === 429, '제한이 걸리지 않음: ' + last);
  });
}

let fatal = null;
try { await main(); } catch (err) { fatal = err; }
finally { stopServer(); }
const failed = results.filter(r => !r.ok);
console.log(`\n결과: ${results.length - failed.length}/${results.length} 통과`);
if (fatal) { console.error('테스트 준비 중 오류:', fatal.message); process.exit(1); }
if (results.length !== 4 || failed.length) process.exit(1);
