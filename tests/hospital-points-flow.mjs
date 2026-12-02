// ZENO 병원 답변 포인트·보호자 홈 광고 흐름 자동 테스트 (2026-12-02: 수의사 Q&A 종료 후)
// - 수의사 Q&A API가 제거되었는지, 기존 Q&A 적립 내역은 보존되는지 확인합니다.
// - worker.js를 wrangler dev --local로 띄우고, 로컬 D1(임시 폴더)에서만 실행합니다.
// - 운영 데이터베이스(--remote)에는 접속하지 않습니다.
// - 비밀번호·비밀키는 테스트 전용 가짜 값이며 실제 값과 무관합니다.
// 실행: node tests/hospital-points-flow.mjs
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
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-points-test-'));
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
const legacyQuestion = '00000000-0000-4000-8000-000000000001';
function localSql(sql) {
  run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--local', '--persist-to', PERSIST, '--command', sql]);
}
async function startServer() {
  // 로컬 D1에만 스키마 적용
  run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--local', '--persist-to', PERSIST, '--file=schema.sql']);
  // Model an existing installation with answers written before points were available.
  localSql(`DROP TABLE hospital_point_entries;
    INSERT INTO vetqa_questions VALUES('${legacyQuestion}','legacy-owner','이전 질문','방문 준비물 질문','기타','일반','open','2026-01-01','2026-01-01');
    INSERT INTO vetqa_answers VALUES('legacy-answer','${legacyQuestion}','soo','','이전에 등록한 답변','visible','2026-01-01','2026-01-01');
    INSERT INTO questions VALUES('legacy-private','legacy-owner','soo','','이전 문의','기존 답변','answered','2026-01-01','2026-01-01');`);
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

// ---------- tests ----------
async function main() {
  await startServer();
  console.log('로컬 서버 준비 완료 (로컬 D1 전용)\n');
  const regA = await api('POST', '/api/auth/register', {body: {username: 'qa_owner_a', password: 'test-password-a1', displayName: '질문자A'}});
  const regB = await api('POST', '/api/auth/register', {body: {username: 'qa_owner_b', password: 'test-password-b1', displayName: '질문자B'}});
  expect(regA.status === 201 && regB.status === 201, '보호자 가입 실패');
  const A = regA.data.token, B = regB.data.token;
  const soo = (await api('POST', '/api/login', {body: {hospitalId: 'soo', pin: PINS.soo}})).data.token;
  const naeum = (await api('POST', '/api/login', {body: {hospitalId: 'naeum', pin: PINS.naeum}})).data.token;
  expect(soo && naeum, '병원 로그인 실패');
  let privateId = null;
  await check(1, '수의사 Q&A API는 모두 제거됨 (보호자·병원·공개)', async () => {
    const calls = [
      ['GET', '/api/public/vetqa', {}],
      ['GET', '/api/public/vetqa/' + legacyQuestion, {}],
      ['POST', '/api/vetqa', {token: A, body: {title: '밥을 안 먹어요', body: '고양이가 이틀째 사료를 안 먹어요.', species: '고양이', field: '일반'}}],
      ['GET', '/api/vetqa/mine', {token: A}],
      ['DELETE', '/api/vetqa/' + legacyQuestion, {token: A}],
      ['GET', '/api/hospital/vetqa?hospitalId=soo', {token: soo}],
      ['PUT', '/api/hospital/vetqa/' + legacyQuestion + '/answer', {token: soo, body: {hospitalId: 'soo', body: '이전에 등록한 답변을 수정합니다.'}}],
    ];
    for (const [m, u, o] of calls) {
      const r = await api(m, u, o);
      expect(r.status === 404, m + ' ' + u + ' 가 아직 응답함: ' + r.status);
    }
  });
  await check(2, '기존 수의사 Q&A 데이터는 삭제되지 않음', async () => {
    const r = spawnSync(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--local', '--persist-to', PERSIST, '--json', '--command',
      "SELECT (SELECT COUNT(*) FROM vetqa_questions) q, (SELECT COUNT(*) FROM vetqa_answers) a"], {cwd: ROOT, encoding: 'utf8'});
    const row = JSON.parse(r.stdout)[0].results[0];
    expect(row.q === 1 && row.a === 1, '기존 Q&A 행이 사라짐: ' + JSON.stringify(row));
  });
  await check(3, '기존 진료 전 질문(/api/questions)은 그대로 동작', async () => {
    const r = await api('POST', '/api/questions', {token: A, body: {hospitalId: 'soo', petName: '나비', text: '내원 전에 금식이 필요한가요?'}});
    expect(r.status === 201, '기존 질문 실패: ' + r.status);
    privateId = r.data.id;
  });

  const wallet = (hid = 'soo', token = soo) => api('GET', '/api/hospital/points?hospitalId=' + hid, {token});
  const buy = (requestId, token = soo, expectedCost = 300) => api('POST', '/api/hospital/point-ads',
    {token, body: {hospitalId: 'soo', requestId, expectedCost}});
  const ads = () => api('GET', '/api/public/hospital-ads');
  await check(4, '병원별 잔액·접근 권한과 잔액 부족 처리', async () => {
    expect((await wallet()).data.balance === 0, '신규 병원 잔액이 0이 아님');
    expect((await wallet('naeum', naeum)).data.balance === 0, '병원별 잔액 불일치');
    for (const token of [A, naeum, null]) {
      expect((await wallet('soo', token)).status === 401, '다른 계정의 잔액 조회 허용');
      expect((await buy(crypto.randomUUID(), token)).status === 401, '권한 없는 광고 구매 허용');
    }
    expect((await buy(crypto.randomUUID())).status === 409, '잔액 부족 구매 허용');
    expect((await ads()).data.ads.length === 0, '신청 전 광고 노출');
  });
  await check(5, '기존 비공개 답변 수정은 미적립', async () => {
    const priv = await api('PATCH', '/api/questions/legacy-private', {token: soo, body: {answer: '이전 안내 수정'}});
    expect(priv.data.pointsAwarded === 0 && (await wallet()).data.balance === 0, '기존 답변에 신규 포인트 적립');
  });
  await check(6, '진료 전 질문 첫 답변 동시 저장과 수정', async () => {
    const answer = token => api('PATCH', '/api/questions/' + privateId, {token, body: {answer: '방문 시 진료 기록을 가져와 주세요.'}});
    expect((await answer(naeum)).status === 401, '다른 병원의 비공개 답변 허용');
    const attempts = await Promise.all([answer(soo), answer(soo)]);
    expect(attempts.every(r => r.status === 200) && attempts.map(r => r.data.pointsAwarded).sort().join() === '0,100', '동시 비공개 답변 중복 적립');
    expect((await answer(soo)).data.pointsAwarded === 0 && (await wallet()).data.balance === 100, '비공개 답변 수정 중복 적립');
  });
  await check(7, '이전 수의사 Q&A 적립 내역은 잔액·내역에 그대로 남음', async () => {
    localSql("INSERT INTO hospital_point_entries(hospital_id,kind,reference,points,created_at) VALUES('soo','vetqa','legacy-q1',100,'2026-11-20T00:00:00.000Z'),('soo','vetqa','legacy-q2',100,'2026-11-21T00:00:00.000Z')");
    const w = (await wallet()).data;
    expect(w.balance === 300 && w.history.filter(x => x.kind === 'vetqa').length === 2, '이전 적립 내역 불일치: ' + JSON.stringify(w));
    expect((await wallet('naeum', naeum)).data.balance === 0, '다른 병원 잔액 변경');
  });
  let paidId;
  await check(8, '광고 동시 신청·재전송은 한 번만 차감하고 24시간 공개', async () => {
    expect((await buy(crypto.randomUUID(), soo, 1)).status === 409, '다른 가격으로 구매 허용');
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    const attempts = await Promise.all(ids.map(id => buy(id)));
    const created = attempts.findIndex(r => r.status === 201);
    expect(created >= 0 && attempts[1-created].status === 409, '동시 광고 신청 처리 실패');
    paidId = ids[created];
    const replay = await buy(paidId), ad = attempts[created].data.ad;
    expect(replay.status === 200 && replay.data.ad.expiresAt === ad.expiresAt, '재전송에 새 광고 생성');
    expect(Date.parse(ad.expiresAt)-Date.parse(ad.startedAt) === 24*3600000, '광고 기간 오류');
    const w = (await wallet()).data;
    expect(w.balance === 0 && w.activeUntil === ad.expiresAt && w.history.filter(x => x.kind === 'home_ad' && x.points === -300).length === 1, '잔액·광고 내역 불일치');
    expect((await wallet('naeum', naeum)).data.balance === 0, '다른 병원의 포인트 차감');
    const feed = (await ads()).data.ads;
    expect(feed.length === 1 && feed[0].hospitalId === 'soo' && Object.keys(feed[0]).sort().join() === 'expiresAt,hospitalId', '보호자 광고 공개 필드 오류');
  });
  await check(9, '만료 시 광고 종료, 적립 내역 보존 및 새 포인트로 재집행', async () => {
    localSql("UPDATE hospital_point_entries SET created_at='2026-01-01T00:00:00.000Z', expires_at='2026-01-02T00:00:00.000Z' WHERE kind='home_ad'");
    expect((await ads()).data.ads.length === 0, '만료 광고가 공개됨');
    expect((await wallet()).data.activeUntil === null && (await buy(paidId)).status === 200, '만료 처리 또는 기존 요청 재전송 오류');
    expect((await wallet()).data.balance === 0 && (await buy(crypto.randomUUID())).status === 409, '만료 시 차감 복원');
    for (let i=0; i<3; i++) {
      const {data:q} = await api('POST','/api/questions',{token:A,body:{hospitalId:'soo',text:'방문 시 필요한 준비물이 있나요?'}});
      await api('PATCH','/api/questions/'+q.id,{token:soo,body:{answer:'기존 진료 기록을 가져와 주세요.'}});
    }
    expect((await buy(crypto.randomUUID())).status === 201 && (await ads()).data.ads.length === 1, '만료 후 다시 광고를 시작할 수 없음');
  });

  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 통과`);
  if (failed.length) process.exitCode = 1;
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(stopServer);
