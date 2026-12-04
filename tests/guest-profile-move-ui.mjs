// ZENO 기기 기록 → 체험 계정 이전(PR #378) 화면 통합 테스트
// - 실제 worker.js(로컬 D1)와 현재 owner.html을 브라우저(390px)에서 함께 실행합니다.
// - playwright 필요 (CHROME_PATH로 브라우저 위치 지정 가능)
// - worker.js를 wrangler dev --local로 띄우고, 로컬 D1(임시 폴더)에서만 실행합니다.
// - 운영 데이터베이스(--remote)에는 접속하지 않습니다.
// - 비밀번호·비밀키는 테스트 전용 가짜 값이며 실제 값과 무관합니다.
// 실행: node tests/guest-profile-move-ui.mjs
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {webcrypto as crypto} from 'node:crypto';
import {createRequire} from 'node:module';
let chromium;
try{({chromium}=await import('playwright'));}
catch{({chromium}=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM||import.meta.url)('playwright'));}

const PORT = Number(process.env.ZENO_TEST_PORT || 8799);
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



const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const HTML = fs.readFileSync(path.join(ROOT, 'owner.html'), 'utf8');
const MOVE_KEY = 'zeno-guest-profile-move-v1';
const DEVICE = {
  pets: [{id: 'dp1', name: '노아', species: '고양이', age: '3', photoUrl: PNG}, {id: 'dp2', name: '두삼', species: '고양이'}, {id: 'dp2', name: '두삼중복', species: '고양이'}],
  records: [{id: 'dr1', petId: 'dp1', kind: '검진', date: '2026-12-01', memo: '건강검진'}, {id: 'dr2', petId: 'dp2', kind: '접종', date: '2026-11-20', memo: '종합백신'}],
  favorites: ['soo'],
};
let browser;
// 브라우저 하나 = 기기 하나. hooks로 특정 API를 막거나 늦출 수 있음.
async function device(hooks = {}) {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const calls = [];
  await context.route(/^https?:\/\//, async route => {
    const u = new URL(route.request().url());
    if (u.host !== 'zeno.test') return route.fulfill({status: 404, body: ''});
    if (u.pathname === '/owner') return route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: HTML});
    if (!u.pathname.startsWith('/api/')) return route.fulfill({status: 404, body: ''});
    const key = route.request().method() + ' ' + u.pathname;
    calls.push(key);
    for (const [pattern, fn] of Object.entries(hooks)) if (key.startsWith(pattern)) { const r = await fn(route); if (r === 'handled') return; }
    const res = await route.fetch({url: BASE + u.pathname + u.search});
    return route.fulfill({response: res});
  });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  return {context, page, calls, errors};
}
async function openApp(d, seed) {
  if (seed) {
    await d.context.addInitScript(([k, v]) => { if (!localStorage.getItem('__seeded')) { localStorage.setItem(k, v); localStorage.setItem('__seeded', '1'); } }, ['zeno-guest-pet-profile-v1', JSON.stringify(seed)]);
  }
  await d.page.goto('http://zeno.test/owner', {waitUntil: 'domcontentloaded'});
  await d.page.waitForFunction(() => typeof zenoStarted !== 'undefined' && zenoStarted === true, null, {timeout: 20000});
  await d.page.waitForTimeout(800);
}
const petsShown = page => page.evaluate(() => { state.page = 'pets'; render(); return (document.querySelector('main')?.innerText.match(/등록한 아이\s*(\d+)마리/) || [])[1]; });
const move = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), MOVE_KEY);
const local = page => page.evaluate(() => JSON.parse(localStorage.getItem('zeno-guest-pet-profile-v1') || 'null'));
const token = page => page.evaluate(() => localStorage.getItem('zeno-owner-auth'));

const notices = page => page.evaluate(() => { state.page = 'login'; state.authMode = 'register'; render(); return [...document.querySelectorAll('.zeno-auth-notice')].map(n => n.textContent); });
const ALL_KEPT = '그대로 계정에 남아요';
const MAYBE_LEFT = '아직 계정으로 옮겨지지 않았을 수 있어요';

async function main() {
  await startServer();
  browser = await chromium.launch({headless: true, executablePath: process.env.CHROME_PATH || undefined});
  console.log('로컬 서버·브라우저 준비 완료\n');
  let A;
  await check(1, '기기 기록이 체험 계정 내 아이에 보이고, 다시 열어도 중복 저장 없음', async () => {
    A = await device();
    await openApp(A, DEVICE);
    expect(await petsShown(A.page) === '2', '내 아이 수 이상: ' + await petsShown(A.page));
    const t = await token(A.page);
    const b = (await api('GET', '/api/bootstrap', {token: t})).data;
    expect(b.owner.guest === true && b.profile.pets.length === 2 && b.profile.records.length === 2 && b.profile.favorites[0] === 'soo', '서버 기록 이상: ' + JSON.stringify(b.profile));
    expect(b.petPhotos.dp1 === PNG, '사진 이전 안 됨');
    const m = await move(A.page);
    expect(m.profileDone === true && m.photosPending.length === 0 && m.ownerId === b.owner.id, '이전 상태 이상: ' + JSON.stringify(m));
    expect((await local(A.page)).pets.length === 3, '기기 원본이 바뀜');
    A.calls.length = 0;
    await A.page.reload(); await A.page.waitForFunction(() => zenoStarted === true); await A.page.waitForTimeout(600);
    expect(!A.calls.some(c => c.includes('merge-device') || c.startsWith('PUT /api/pet-photos')), '다시 열 때 또 옮김: ' + A.calls.join(','));
    expect(await petsShown(A.page) === '2', '다시 연 뒤 내 아이 수 이상');
    expect(!A.errors.length, '화면 오류: ' + A.errors.join('\n'));
  });
  await check(2, '사진 업로드 실패 → 프로필은 완료, 사진만 다음 실행 때 재시도(기존 사진 덮어쓰기 없음)', async () => {
    let fail = true;
    const D = await device({'PUT /api/pet-photos/': async route => fail ? (await route.fulfill({status: 500, contentType: 'application/json', body: '{"error":"x"}'}), 'handled') : null});
    await openApp(D, DEVICE);
    let m = await move(D.page);
    expect(m.profileDone === true && JSON.stringify(m.photosPending) === '["dp1"]', '실패 사진 보류 안 됨: ' + JSON.stringify(m));
    fail = false;
    await D.page.reload(); await D.page.waitForFunction(() => zenoStarted === true); await D.page.waitForTimeout(800);
    m = await move(D.page);
    expect(m.photosPending.length === 0, '재시도 안 됨');
    const b = (await api('GET', '/api/bootstrap', {token: await token(D.page)})).data;
    expect(b.petPhotos.dp1 === PNG, '재시도 사진 저장 안 됨');
    // 다른 사진이 이미 계정에 있으면 덮어쓰지 않음
    const E = await device({'PUT /api/pet-photos/': async route => fail ? (await route.fulfill({status: 500, body: '{}'}), 'handled') : null});
    fail = true;
    await openApp(E, DEVICE);
    const t = await token(E.page);
    await api('PUT', '/api/pet-photos/dp1', {token: t, body: {image: 'data:image/png;base64,AAAA'}});
    fail = false;
    await E.page.reload(); await E.page.waitForFunction(() => zenoStarted === true); await E.page.waitForTimeout(800);
    const b2 = (await api('GET', '/api/bootstrap', {token: t})).data;
    expect(b2.petPhotos.dp1 === 'data:image/png;base64,AAAA', '계정 사진을 덮어씀');
    expect((await move(E.page)).photosPending.length === 0, '보류 정리 안 됨');
  });
  await check(3, '같은 기기에 새 체험 계정이 연결돼도 처음 계정 외에는 자동으로 옮기지 않음', async () => {
    const first = (await move(A.page)).ownerId;
    await A.page.evaluate(() => localStorage.removeItem('zeno-owner-auth'));
    await A.page.reload(); await A.page.waitForFunction(() => zenoStarted === true); await A.page.waitForTimeout(800);
    const t = await token(A.page);
    const b = (await api('GET', '/api/bootstrap', {token: t})).data;
    expect(b.owner.id !== first && b.owner.guest === true, '새 체험 계정 아님');
    expect(b.profile.pets.length === 0, '새 계정에 기기 기록이 옮겨짐');
    expect((await move(A.page)).ownerId === first, '이전 대상 계정 기록이 바뀜');
  });
  await check(4, '이전 도중 계정이 바뀌면 결과를 반영·완료 처리하지 않음', async () => {
    let release;
    const gate = new Promise(r => { release = r; });
    const F = await device({'POST /api/profile/merge-device': async () => { await gate; return null; }});
    await F.context.addInitScript(([k, v]) => { if (!localStorage.getItem('__seeded')) { localStorage.setItem(k, v); localStorage.setItem('__seeded', '1'); } }, ['zeno-guest-pet-profile-v1', JSON.stringify(DEVICE)]);
    await F.page.goto('http://zeno.test/owner', {waitUntil: 'domcontentloaded'});
    await F.page.waitForFunction(() => zenoGuestMoving === true, null, {timeout: 20000});
    await F.page.evaluate(() => { state.ownerToken = 'switched'; state.owner = {id: 'other', guest: false}; });
    release();
    await F.page.waitForFunction(() => zenoGuestMoving === false);
    const m = await move(F.page);
    expect(m && m.profileDone === false, '계정 변경 중 완료 처리됨: ' + JSON.stringify(m));
    expect(await F.page.evaluate(() => state.pets.every(p => !['dp1', 'dp2'].includes(p.id)) || state.pets.length === 0), '바뀐 계정 화면에 기록 반영됨');
  });
  await check(5, '저장 한도 초과: 들어간 만큼만 저장, 완료 처리 안 함, 안내 1회, 기기 원본 유지', async () => {
    const many = {pets: Array.from({length: 22}, (_, i) => ({id: 'm' + i, name: '아이' + i, species: '고양이'})), records: [{id: 'mr21', petId: 'm21', memo: '한도 밖 아이 기록'}, {id: 'mr0', petId: 'm0', memo: '첫 아이 기록'}], favorites: []};
    const G = await device();
    await openApp(G, many);
    const m = await move(G.page);
    expect(m.profileDone === false && m.skipped.pets === 2 && m.skipped.records === 1 && m.notified === true, '한도 처리 이상: ' + JSON.stringify(m));
    expect(await petsShown(G.page) === '20', '내 아이 20마리 아님');
    expect((await local(G.page)).pets.length === 22, '기기 원본 손실');
  });
  await check(6, '회원가입 전환 후에도 같은 ownerId·옮긴 기록 유지, 백업에 기기·계정 기록 포함', async () => {
    const t = await token(A.page);
    await A.page.evaluate(() => localStorage.removeItem('zeno-owner-auth'));
    const D = await device();
    await openApp(D, DEVICE);
    const before = (await api('GET', '/api/bootstrap', {token: await token(D.page)})).data;
    const c = await api('POST', '/api/auth/claim', {token: await token(D.page), body: {username: 'ui_moved_owner', password: 'test-password-9', displayName: '옮긴보호자'}});
    expect(c.status === 200 && c.data.owner.id === before.owner.id, '전환 실패');
    await D.page.evaluate(t => localStorage.setItem('zeno-owner-auth', t), c.data.token);
    await D.page.reload(); await D.page.waitForFunction(() => zenoStarted === true); await D.page.waitForTimeout(800);
    expect(await petsShown(D.page) === '2', '전환 후 내 아이 이상');
    const backup = await D.page.evaluate(() => zenoCollectBackup().count);
    expect(backup.pets >= 5, '백업에 기기·계정 기록 누락: ' + JSON.stringify(backup));
    expect(!D.errors.length, '화면 오류: ' + D.errors.join('\n'));
  });
  await check(7, '한글 건강 기록이 많아 60,000바이트를 넘으면 나눠 보내서 모두 이전', async () => {
    const recs = Array.from({length: 60}, (_, i) => ({id: 'kr' + i, petId: 'kp', kind: '메모', date: '2026-12-01', memo: '한글건강기록'.repeat(70)}));
    const H = await device();
    await openApp(H, {pets: [{id: 'kp', name: '한글이', species: '고양이'}], records: recs, favorites: []});
    const merges = H.calls.filter(c => c === 'POST /api/profile/merge-device').length;
    const b = (await api('GET', '/api/bootstrap', {token: await token(H.page)})).data;
    const m = await move(H.page);
    expect(merges >= 2, '나눠 보내지 않음: ' + merges);
    expect(b.profile.records.length === 60 && m.profileDone === true, `기록 ${b.profile.records.length}개, 완료 ${m.profileDone}`);
    expect((await local(H.page)).records.length === 60, '기기 원본 변경');
  });
  await check(8, '사진 API가 existed를 돌려주면 서버 사진으로 화면을 맞춤', async () => {
    const SERVER_PHOTO = 'data:image/png;base64,QUJDRA==';
    let done = false;
    const I = await device({'PUT /api/pet-photos/': async route => {
      if (!done) { done = true; const auth = route.request().headers()['authorization']; await fetch(BASE + new URL(route.request().url()).pathname, {method: 'PUT', headers: {'content-type': 'application/json', authorization: auth}, body: JSON.stringify({image: SERVER_PHOTO})}); }
      return null;
    }});
    await openApp(I, DEVICE);
    expect(done, '사진 업로드가 실행되지 않음');
    expect(await I.page.evaluate(() => state.petPhotos.dp1) === SERVER_PHOTO, '화면 사진이 서버 사진과 다름');
    expect((await move(I.page)).photosPending.length === 0, '보류 정리 안 됨');
  });
  await check(9, '미완료 상태 회원가입: 안내 표시, 가입 막지 않음, 기기 원본·백업 유지', async () => {
    const many = {pets: Array.from({length: 22}, (_, i) => ({id: 'j' + i, name: '아이' + i, species: '고양이'})), records: [], favorites: []};
    const J = await device();
    await openApp(J, many);
    const id = (await move(J.page)).ownerId;
    await J.page.evaluate(() => { state.page = 'login'; state.authMode = 'register'; render(); });
    const ns = await notices(J.page);
    expect(ns.length === 1 && ns[0].includes('기록 2개는 계정으로 옮기지 못했어요') && !ns[0].includes(ALL_KEPT), '부분 완료 안내 이상: ' + JSON.stringify(ns));
    await J.page.fill('#zeno-username', 'ui_partial_owner');
    await J.page.fill('#zeno-displayname', '부분이전');
    await J.page.fill('#zeno-password', 'test-password-9');
    await J.page.locator('form#owner-auth [type=submit]').click();
    await J.page.waitForFunction(() => state.owner && state.owner.guest === false, null, {timeout: 15000});
    expect(await J.page.evaluate(() => state.owner.id) === id, 'ownerId 바뀜');
    const b = (await api('GET', '/api/bootstrap', {token: await token(J.page)})).data;
    expect(b.profile.pets.length === 20, '가입 후 계정 기록 이상');
    expect((await local(J.page)).pets.length === 22, '기기 원본 손실');
    const backup = await J.page.evaluate(() => zenoCollectBackup().count);
    expect(backup.pets >= 22, '백업에 미이전 기록 없음: ' + JSON.stringify(backup));
    expect(!J.errors.length, '화면 오류: ' + J.errors.join('\n'));
  });
  await check(10, '이전 중 회원가입: 가입 성공, 화면 기록 = 서버 기록, 완료 처리 안 함', async () => {
    let release;
    const gate = new Promise(r => { release = r; });
    const K = await device({'POST /api/profile/merge-device': async () => { await gate; return null; }});
    await K.context.addInitScript(([k, v]) => { if (!localStorage.getItem('__seeded')) { localStorage.setItem(k, v); localStorage.setItem('__seeded', '1'); } }, ['zeno-guest-pet-profile-v1', JSON.stringify(DEVICE)]);
    await K.page.goto('http://zeno.test/owner', {waitUntil: 'domcontentloaded'});
    await K.page.waitForFunction(() => zenoGuestMoving === true, null, {timeout: 20000});
    const running = await notices(K.page);
    expect(running.length === 1 && running[0].includes('옮기는 중') && !running[0].includes(ALL_KEPT), '진행 중 안내 이상: ' + JSON.stringify(running));
    await K.page.fill('#zeno-username', 'ui_race_owner');
    await K.page.fill('#zeno-displayname', '동시가입');
    await K.page.fill('#zeno-password', 'test-password-9');
    await K.page.locator('form#owner-auth [type=submit]').click();
    await K.page.waitForFunction(() => state.owner && state.owner.guest === false, null, {timeout: 15000});
    release();
    await K.page.waitForFunction(() => zenoGuestMoving === false);
    await K.page.evaluate(() => refresh());
    await K.page.waitForTimeout(500);
    const b = (await api('GET', '/api/bootstrap', {token: await token(K.page)})).data;
    const shown = await K.page.evaluate(() => state.pets.map(p => p.id).sort().join(','));
    expect(shown === b.profile.pets.map(p => p.id).sort().join(','), `화면(${shown})과 서버 기록 불일치`);
    expect(b.profile.pets.length === 0, '전환된 계정에 병합 저장됨');
    expect((await move(K.page)).profileDone === false, '완료 처리됨');
    expect((await local(K.page)).pets.length === 3, '기기 원본 손실');
  });
  await check(11, '완료 상태: "그대로 남아요" 안내 하나만 표시', async () => {
    const D = await device();
    await openApp(D, DEVICE);
    const n2 = await notices(D.page);
    expect(n2.length === 1 && n2[0].includes(ALL_KEPT), '완료 안내 이상: ' + JSON.stringify(n2));
  });
  await check(12, '분할 전송 중 네트워크 오류: 실패로 기록, 정확하지 않은 안내 대신 "남아 있을 수 있어요", 다음 실행 때 완료', async () => {
    let n = 0, fail = true;
    const recs = Array.from({length: 60}, (_, i) => ({id: 'nr' + i, petId: 'np', memo: '한글건강기록'.repeat(70)}));
    const L = await device({'POST /api/profile/merge-device': async route => { n++; if (fail && n === 3) { await route.abort('failed'); return 'handled'; } return null; }});
    await openApp(L, {pets: [{id: 'np', name: '네트워크', species: '고양이'}], records: recs, favorites: ['soo']});
    let m = await move(L.page);
    expect(m.result === 'failed' && m.profileDone === false, '실패 기록 안 됨: ' + JSON.stringify(m));
    let ns = await notices(L.page);
    expect(ns.length === 1 && ns[0].includes(MAYBE_LEFT) && !ns[0].includes(ALL_KEPT), '실패 안내 이상: ' + JSON.stringify(ns));
    fail = false;
    await L.page.evaluate(() => { state.page = 'home'; render(); });
    await L.page.reload(); await L.page.waitForFunction(() => zenoStarted === true); await L.page.waitForTimeout(1000);
    m = await move(L.page);
    const b = (await api('GET', '/api/bootstrap', {token: await token(L.page)})).data;
    expect(m.result === 'done' && b.profile.records.length === 60, `재시도 후 ${m.result}, 기록 ${b.profile.records.length}`);
    ns = await notices(L.page);
    expect(ns.length === 1 && ns[0].includes(ALL_KEPT), '완료 후 안내 이상');
  });
  await check(13, 'existed 뒤 bootstrap 실패: 사진 재시도 대상 유지·완료 아님, 다음 실행 때 서버 사진으로 정리(덮어쓰기 없음)', async () => {
    const SERVER_PHOTO = 'data:image/png;base64,WFla';
    let planted = false, failBoot = false;
    const P = await device({
      'PUT /api/pet-photos/': async route => {
        if (!planted) { planted = true; failBoot = true; const auth = route.request().headers()['authorization']; await fetch(BASE + new URL(route.request().url()).pathname, {method: 'PUT', headers: {'content-type': 'application/json', authorization: auth}, body: JSON.stringify({image: SERVER_PHOTO})}); }
        return null;
      },
      'GET /api/bootstrap': async route => failBoot ? (await route.fulfill({status: 500, contentType: 'application/json', body: '{"error":"x"}'}), 'handled') : null,
    });
    await openApp(P, DEVICE);
    let m = await move(P.page);
    expect(m.result === 'photos' && JSON.stringify(m.photosPending) === '["dp1"]', '동기화 실패가 완료 처리됨: ' + JSON.stringify(m));
    let ns = await notices(P.page);
    expect(ns.length === 1 && ns[0].includes(MAYBE_LEFT), '사진 남음 안내 이상: ' + JSON.stringify(ns));
    failBoot = false;
    await P.page.evaluate(() => { state.page = 'home'; render(); });
    await P.page.reload(); await P.page.waitForFunction(() => zenoStarted === true); await P.page.waitForTimeout(1000);
    m = await move(P.page);
    expect(m.result === 'done' && m.photosPending.length === 0, '다음 실행 정리 안 됨: ' + JSON.stringify(m));
    expect(await P.page.evaluate(() => state.petPhotos.dp1) === SERVER_PHOTO, '화면 사진이 서버 사진과 다름');
    const b = (await api('GET', '/api/bootstrap', {token: await token(P.page)})).data;
    expect(b.petPhotos.dp1 === SERVER_PHOTO, '서버 사진을 덮어씀');
  });
  await check(14, '아이·저장 병원 자체가 커도 요청마다 60,000바이트 이하, 한 항목이 한도를 넘으면 보내지 않고 기기에 남김', async () => {
    const sizes = [];
    const Q = await device({'POST /api/profile/merge-device': async route => { sizes.push(Buffer.byteLength(route.request().postData() || '', 'utf8')); return null; }});
    const pets = Array.from({length: 30}, (_, i) => ({id: 'bp' + i, name: '긴이름' + i, species: '고양이', note: '가'.repeat(2500)}));
    pets.push({id: 'huge', name: '거대', species: '고양이', note: '가'.repeat(30000)});
    const favorites = Array.from({length: 40}, (_, i) => 'pub' + String(i).padStart(3, '0') + '가'.repeat(400));
    await openApp(Q, {pets, records: [{id: 'hr', petId: 'huge', memo: '거대한 아이 기록'}], favorites});
    const m = await move(Q.page);
    expect(sizes.length >= 3 && sizes.every(n => n <= 60000), '요청 크기 초과: ' + sizes.join(','));
    expect(!Q.calls.some(c => c.includes('413')), '413 발생');
    const b = (await api('GET', '/api/bootstrap', {token: await token(Q.page)})).data;
    expect(b.profile.pets.length === 20 && !b.profile.pets.some(p => p.id === 'huge'), '아이 저장 이상: ' + b.profile.pets.length);
    expect(m.result === 'partial' && m.skipped.pets >= 11, '부분 완료 기록 이상: ' + JSON.stringify(m));
    expect((await local(Q.page)).pets.length === 31, '기기 원본 손실');
  });
}

let fatal = null;
try { await main(); } catch (err) { fatal = err; }
finally { try { await browser?.close(); } catch {} stopServer(); }
const failed = results.filter(r => !r.ok);
console.log(`\n결과: ${results.length - failed.length}/${results.length} 통과`);
if (fatal) { console.error('테스트 준비 중 오류:', fatal.message); process.exit(1); }
if (results.length !== 14 || failed.length) process.exit(1);
