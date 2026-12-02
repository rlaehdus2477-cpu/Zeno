// ZENO 보호자 커뮤니티 자동 테스트 (2026-12-02)
// - worker.js를 wrangler dev --local로 띄우고, 로컬 D1·로컬 Durable Object·로컬 R2(임시 폴더)에서만 실행합니다.
// - 운영 데이터베이스(--remote)에는 접속하지 않습니다. 비밀번호·비밀키는 테스트 전용 가짜 값입니다.
// - 서로 다른 두 보호자(A, B)가 실제로 메시지를 주고받고, B가 WebSocket으로 실시간 알림을 받는지 확인합니다.
// 실행: node tests/community-flow.mjs
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {webcrypto as crypto} from 'node:crypto';

const PORT = Number(process.env.ZENO_TEST_PORT || 8797);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'zeno-test-only-secret-not-production';
const ADMIN_PIN = 'admin-test-pin';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-community-test-'));
const WRANGLER = path.join(ROOT, 'node_modules', '.bin', 'wrangler');
// 32x24 JPEG with an EXIF block (camera + GPS) to confirm metadata removal.
const EXIF_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QBsRXhpZgAATU0AKgAAAAgAAgEPAAIAAAAIAAAAJoglAAQAAAABAAAALgAAAABUZXN0Q2FtAAACAAEAAgAAAAJOAAAAAAIABQAAAAMAAABMAAAAAAAAACQAAAABAAAAAAAAAAEAAAAAAAAAAf/bAEMABgQFBgUEBgYFBgcHBggKEAoKCQkKFA4PDBAXFBgYFxQWFhodJR8aGyMcFhYgLCAjJicpKikZHy0wLSgwJSgpKP/bAEMBBwcHCggKEwoKEygaFhooKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKP/AABEIABgAIAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AOsooor6Y+eCiiigAooooAKKKKAP/9k=', 'base64');

const results = [];
let current = null;
async function check(no, title, fn) {
  current = {no, title, ok: true, notes: []};
  try { await fn(); } catch (err) { current.ok = false; current.notes.push(err.message); }
  results.push(current);
  console.log(`${current.ok ? 'PASS' : 'FAIL'}  ${no}. ${title}${current.ok ? '' : '\n      → ' + current.notes.join('\n      → ')}`);
}
function expect(cond, message) { if (!cond) throw new Error(message); }

async function api(method, url, {token, body, raw, type} = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: {...(raw ? {'content-type': type || 'image/jpeg'} : {'content-type': 'application/json'}), ...(token ? {authorization: 'Bearer ' + token} : {})},
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('json')) { try { data = await res.json(); } catch {} }
  else data = Buffer.from(await res.arrayBuffer());
  return {status: res.status, data, headers: res.headers};
}
const uid = () => crypto.randomUUID();
const send = (token, room, body, extra = {}) => api('POST', `/api/community/rooms/${room}/messages`, {token, body: {body, clientId: uid(), ...extra}});

function run(cmd, args) {
  const r = spawnSync(cmd, args, {cwd: ROOT, encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} 실패\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}
function localSql(sql) {
  return JSON.parse(run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--config', path.join(PERSIST, 'wrangler.test.toml'), '--local', '--persist-to', PERSIST, '--json', '--command', sql]))[0].results;
}
// 기본은 운영과 같은 설정(사진을 D1에 저장)으로 실행합니다. ZC_STORAGE=r2 이면 로컬 전용 R2를 붙여 R2 저장 경로를 검사합니다 (운영 wrangler.toml은 건드리지 않음).
function testConfig() {
  let toml = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8')
    .replace(/^main = "worker.js"$/m, `main = ${JSON.stringify(path.join(ROOT, 'worker.js'))}`)
    .replace(/^directory = "\.\/images\/feeds"$/m, `directory = ${JSON.stringify(path.join(ROOT, 'images', 'feeds'))}`);
  if (process.env.ZC_STORAGE === 'r2' && !/binding = "COMMUNITY_MEDIA"/.test(toml.replace(/^#.*$/gm, ''))) toml += '\n[[r2_buckets]]\nbinding = "COMMUNITY_MEDIA"\nbucket_name = "zeno-community-media-test"\n';
  const file = path.join(PERSIST, 'wrangler.test.toml');
  fs.writeFileSync(file, toml);
  return file;
}
let server;
async function startServer() {
  run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--config', testConfig(), '--local', '--persist-to', PERSIST, '--file=schema.sql']);
  const vars = [['SESSION_SECRET', SECRET], ['ADMIN_PIN', ADMIN_PIN], ['HOSPITAL_SOO_PIN', 'soo-test-pin'], ['HOSPITAL_NAEUM_PIN', 'naeum-test-pin'], ['HOSPITAL_TPLUS_PIN', 'tplus-test-pin']]
    .flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  server = spawn(WRANGLER, ['dev', '--config', path.join(PERSIST, 'wrangler.test.toml'), '--local', '--persist-to', PERSIST, '--ip', '127.0.0.1', '--port', String(PORT), ...vars],
    {cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let log = '';
  server.stdout.on('data', d => { log += d; });
  server.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    try { const r = await api('GET', '/api/ping'); if (r.status === 200 && r.data?.connected) return; } catch {}
  }
  throw new Error('로컬 서버가 시작되지 않았습니다.\n' + log.slice(-3000));
}
function stopServer() {
  if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} }
  fs.rmSync(PERSIST, {recursive: true, force: true});
}
async function register(name) {
  const r = await api('POST', '/api/auth/register', {body: {username: name, password: 'test-password-' + name, displayName: name}});
  expect(r.status === 201, '가입 실패 ' + name + ' ' + r.status);
  return r.data.token;
}
function openSocket(room, ticket) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/community/rooms/${room}/ws?ticket=${encodeURIComponent(ticket)}`);
    const events = [];
    ws.addEventListener('message', ev => events.push(String(ev.data)));
    ws.addEventListener('open', () => resolve({ws, events}));
    ws.addEventListener('error', () => reject(new Error('WebSocket 연결 실패')));
    setTimeout(() => reject(new Error('WebSocket 연결 시간 초과')), 8000);
  });
}
// 2026-12-02 대화방 4개 통합 전 운영 상태(8개 방 + 기존 참여자·메시지)를 로컬 D1에 먼저 만들어 둡니다.
// 첫 커뮤니티 요청 때 worker가 방 정보를 맞추므로, 그 전에 넣어야 실제 운영 전환과 같은 순서가 됩니다.
const LEGACY = {owner: 'legacy-owner-1', vetText: '예전 병원 후기 메시지', healthText: '예전 건강방 메시지', retired: ['all', 'health', 'food', 'region-cheongju']};
function seedLegacyRooms() {
  const t = '2026-11-30T00:00:00.000Z';
  const rooms = [['all', '전체 보호자 소통방', 'general', 10], ['cat', '고양이 보호자방', 'species', 20], ['dog', '강아지 보호자방', 'species', 30], ['exotic', '특수동물 보호자방', 'species', 40],
    ['health', '건강·질환 정보 공유방', 'topic', 50], ['food', '사료·영양 정보 공유방', 'topic', 60], ['vet-review', '동물병원 경험 공유방', 'topic', 70], ['region-cheongju', '청주 보호자 소통방', 'region', 100]];
  localSql(`INSERT INTO community_rooms(id,name,intro,kind,region_code,notice,sort_order,active,created_at) VALUES ${rooms.map(([id, n, k, o]) => `('${id}','${n}','old','${k}',NULL,'',${o},1,'${t}')`).join(',')};`
    + `INSERT INTO community_profiles(owner_id,public_id,nickname,created_at,updated_at) VALUES('${LEGACY.owner}','ulegacyowner01','예전보호자','${t}','${t}');`
    + `INSERT INTO community_members(room_id,owner_id,joined_at,last_read_seq) VALUES('vet-review','${LEGACY.owner}','${t}',0),('health','${LEGACY.owner}','${t}',0);`
    + `INSERT INTO community_messages(room_id,owner_id,client_id,body,status,created_at,updated_at) VALUES('vet-review','${LEGACY.owner}','legacy-1','${LEGACY.vetText}','visible','${t}','${t}'),('health','${LEGACY.owner}','legacy-2','${LEGACY.healthText}','visible','${t}','${t}');`);
}
// 전송 제한 창을 지나간 것으로 만들어 다음 검사가 앞선 검사의 제한에 걸리지 않게 합니다.
const cool = () => localSql("UPDATE community_messages SET created_at='2026-01-01T00:00:00.000Z'");
const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise(r => setTimeout(r, 100)); } return false; };

async function main() {
  await startServer();
  seedLegacyRooms();
  console.log('로컬 서버 준비 완료 (로컬 D1·DO·R2 전용, 통합 전 8개 대화방 데이터 준비)\n');
  const A = await register('cm_owner_a'), B = await register('cm_owner_b'), C = await register('cm_owner_c'), D = await register('cm_owner_d');
  let pa, pb, firstSeq;

  await check(1, '비로그인: 대화방 4개만 정해진 순서로 노출, 실제 데이터만 표시', async () => {
    const r = await api('GET', '/api/community/rooms');
    expect(r.status === 200, 'status ' + r.status);
    expect(JSON.stringify(r.data.rooms.map(x => x.id)) === JSON.stringify(['cat', 'dog', 'exotic', 'vet-review']), '방 ID·순서 불일치: ' + r.data.rooms.map(x => x.id).join(','));
    expect(JSON.stringify(r.data.rooms.map(x => x.name)) === JSON.stringify(['고양이 보호자방', '강아지 보호자방', '특수동물 보호자방', '동물병원 정보 공유방']), '방 이름 불일치');
    expect(JSON.stringify(r.data.rooms.map(x => x.intro)) === JSON.stringify(['고양이 일상·건강·사료·질환 정보 공유', '강아지 일상·건강·사료·질환 정보 공유', '토끼·햄스터·조류·파충류 등 특수동물 정보 공유', '병원 이용 경험·진료비·입원·수술 정보 공유']), '방 설명 불일치');
    const fresh = r.data.rooms.filter(x => x.id !== 'vet-review');
    expect(fresh.every(x => x.memberCount === 0 && x.lastMessage === null && x.unread === 0), '가짜 인원·메시지가 있음');
    const vet = r.data.rooms.find(x => x.id === 'vet-review');
    expect(vet.notice === '보호자 개인의 경험을 공유하는 공간입니다. 정확한 진단과 치료는 수의사에게 상담해 주세요. 특정 병원·의료진에 대한 비방이나 확인되지 않은 사실은 올리지 말아 주세요.', '병원방 안내 문구 누락');
    expect(vet.memberCount === 1 && vet.lastMessage?.preview === LEGACY.vetText, '이름 바뀐 병원방의 기존 참여자·메시지 유실: ' + JSON.stringify(vet));
  });
  await check(2, '비로그인: 메시지 읽기·쓰기·입장권 모두 차단 (401)', async () => {
    for (const [m, u] of [['GET', '/api/community/rooms/cat/messages'], ['POST', '/api/community/rooms/cat/messages'], ['POST', '/api/community/rooms/cat/join'], ['POST', '/api/community/rooms/cat/ws-ticket'], ['GET', '/api/community/me']]) {
      const r = await api(m, u, {body: m === 'POST' ? {body: 'x', clientId: uid()} : undefined});
      expect(r.status === 401, `${m} ${u} → ${r.status}`);
    }
  });
  await check(3, '닉네임 검증 (형식·운영진 사칭·욕설·중복)', async () => {
    for (const bad of ['a', '제노운영자', '수의사김', '병신', '<script>']) expect((await api('PUT', '/api/community/profile', {token: A, body: {nickname: bad}})).status === 400, '허용됨: ' + bad);
    pa = (await api('PUT', '/api/community/profile', {token: A, body: {nickname: '나비맘'}})).data.profile;
    expect(pa?.id?.startsWith('u') && pa.nickname === '나비맘', '프로필 생성 실패');
    expect((await api('PUT', '/api/community/profile', {token: B, body: {nickname: '나비맘'}})).status === 409, '중복 닉네임 허용');
    pb = (await api('PUT', '/api/community/profile', {token: B, body: {nickname: '초코아빠'}})).data.profile;
    await api('PUT', '/api/community/profile', {token: C, body: {nickname: '신고자셋'}});
    expect((await api('PUT', '/api/community/profile', {token: A, body: {nickname: '나비엄마'}})).status === 429, '닉네임 하루 1회 제한 없음');
    const me = (await api('GET', '/api/community/me', {token: A})).data;
    expect(me.features.realtime === true && me.features.images === true, '로컬 실시간·사진 바인딩 확인 실패');
  });
  await check(4, '참여 전 전송 차단, 닉네임 없이 참여 불가, 참여 시 인원 증가', async () => {
    expect((await send(A, 'cat', '안녕하세요')).status === 403, '참여 전 전송 허용');
    expect((await api('POST', '/api/community/rooms/cat/join', {token: D})).status === 409, '닉네임 없이 참여 허용');
    expect((await api('POST', '/api/community/rooms/cat/join', {token: A})).data.memberCount === 1, '인원 1 아님');
    expect((await api('POST', '/api/community/rooms/cat/join', {token: B})).data.memberCount === 2, '인원 2 아님');
    expect((await api('POST', '/api/community/rooms/cat/join', {token: B})).data.memberCount === 2, '중복 참여로 인원 증가');
    expect((await api('POST', '/api/community/rooms/nope/join', {token: A})).status === 404, '없는 방 참여 허용');
  });
  let sock;
  await check(5, '서로 다른 두 사용자 실시간 송수신 (B는 WebSocket 알림 수신 후 메시지 조회)', async () => {
    const t = await api('POST', '/api/community/rooms/cat/ws-ticket', {token: B});
    expect(t.status === 200 && t.data.ticket, '입장권 발급 실패');
    sock = await openSocket('cat', t.data.ticket);
    const r = await send(A, 'cat', '우리 고양이가 요즘 물을 많이 마셔요');
    expect(r.status === 201 && r.data.message.author.nickname === '나비맘' && r.data.message.author.me, 'A 전송 실패 ' + r.status);
    firstSeq = r.data.message.seq;
    expect(await waitFor(() => sock.events.some(e => JSON.parse(e).type === 'message' && JSON.parse(e).seq === firstSeq)), 'B가 실시간 알림을 받지 못함: ' + sock.events);
    const got = await api('GET', '/api/community/rooms/cat/messages?after=0', {token: B});
    expect(got.data.messages.length === 1 && got.data.messages[0].body === '우리 고양이가 요즘 물을 많이 마셔요' && !got.data.messages[0].author.me, 'B 수신 실패');
    const reply = await send(B, 'cat', '병원에서 신장 수치 검사 받아보셨어요?', {replyTo: firstSeq});
    expect(reply.status === 201, 'B 답장 실패');
    const seenByA = await api('GET', `/api/community/rooms/cat/messages?after=${firstSeq}`, {token: A});
    const m = seenByA.data.messages[0];
    expect(m && m.author.nickname === '초코아빠' && m.replyTo?.seq === firstSeq && m.replyTo.nickname === '나비맘' && m.replyTo.preview.startsWith('우리 고양이가'), 'A가 답장을 받지 못함');
  });
  await check(6, '읽지 않은 수·최근 메시지 미리보기는 실제 데이터로 계산', async () => {
    const listA = (await api('GET', '/api/community/rooms', {token: A})).data.rooms.find(x => x.id === 'cat');
    expect(listA.joined && listA.unread === 1 && listA.memberCount === 2 && listA.lastMessage.preview.startsWith('병원에서 신장'), 'A 목록: ' + JSON.stringify(listA));
    const seq = (await api('GET', '/api/community/rooms/cat/messages', {token: A})).data.messages.at(-1).seq;
    await api('POST', '/api/community/rooms/cat/read', {token: A, body: {seq}});
    expect((await api('GET', '/api/community/rooms', {token: A})).data.rooms.find(x => x.id === 'cat').unread === 0, '읽음 처리 후에도 남음');
    const guest = (await api('GET', '/api/community/rooms')).data.rooms.find(x => x.id === 'cat');
    expect(guest.memberCount === 2 && guest.unread === 0 && guest.joined === false, '비로그인 목록 값 오류');
  });
  await check(7, '도배·광고·욕설·개인정보 차단', async () => {
    const blocked = ['제 번호 010-1234-5678로 연락주세요', '공일공 01012345678', 'abc@example.com 으로 메일', 'https://spam.example 들어오세요', 'www.example.kr', '오픈채팅 들어오세요', '카톡 아이디 주세요', '새끼고양이 무료 분양합니다', '부업 고수익 보장', '씨 발 진짜', '아파트 101동 1203호 살아요', '농협 123-4567-8901-23'];
    for (const text of blocked) { const r = await send(A, 'cat', text); expect(r.status === 422, '허용됨: ' + text + ' → ' + r.status); }
    for (const ok of ['고양이 새끼 낳았어요', '시발점이 어디였는지 기억이 안 나요', '오늘 체중 3.5kg, 2026-12-02 접종했어요']) {
      const r = await send(A, 'cat', ok); expect(r.status === 201, '오탐: ' + ok + ' → ' + r.status + ' ' + r.data?.error);
    }
    const dup = await send(A, 'cat', '오늘 체중 3.5kg, 2026-12-02 접종했어요');
    expect(dup.status === 429, '같은 내용 반복 허용');
    const long = await send(A, 'cat', '가'.repeat(501));
    expect(long.status === 400, '500자 초과 허용');
  });
  await check(8, '짧은 시간 연속 전송 제한 (30초에 5건)', async () => {
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await send(B, 'cat', '연속 전송 테스트 ' + i)).status);
    expect(codes.slice(0, 4).every(c => c === 201) && codes.includes(429), '제한 동작 안 함: ' + codes);
  });
  await check(9, '같은 clientId 재전송은 한 번만 저장 (네트워크 재시도 중복 방지)', async () => {
    cool();
    const clientId = uid();
    await api('POST', '/api/community/rooms/cat/join', {token: C});
    const a = await api('POST', '/api/community/rooms/cat/messages', {token: C, body: {body: '재전송 확인', clientId}});
    const b = await api('POST', '/api/community/rooms/cat/messages', {token: C, body: {body: '재전송 확인', clientId}});
    expect(a.status === 201 && b.status === 200 && a.data.message.seq === b.data.message.seq, '중복 저장됨');
  });
  await check(10, 'XSS: 태그는 실행되지 않는 글자로만 저장·전달', async () => {
    const payload = '<img src=x onerror=alert(1)> <script>alert(2)</script>';
    const r = await send(C, 'cat', payload);
    expect(r.status === 201 && r.data.message.body === payload, '본문 변형 또는 저장 실패');
    expect(r.headers.get('content-type').startsWith('application/json') && r.headers.get('x-content-type-options') === 'nosniff', 'JSON 응답 헤더 누락');
  });
  await check(11, '본인 메시지만 삭제 가능, 삭제는 다른 사용자에게 변경으로 전달', async () => {
    const since = (await api('GET', '/api/community/rooms/cat/messages', {token: B})).data.serverTime;
    expect((await api('DELETE', '/api/community/messages/' + firstSeq, {token: B})).status === 404, '남의 메시지 삭제 허용');
    expect((await api('DELETE', '/api/community/messages/' + firstSeq, {token: A})).status === 200, '본인 삭제 실패');
    expect(await waitFor(() => sock.events.some(e => JSON.parse(e).type === 'change' && JSON.parse(e).seq === firstSeq)), '삭제 알림 없음');
    const r = await api('GET', '/api/community/rooms/cat/messages?after=999999&since=' + encodeURIComponent(since), {token: B});
    expect(r.data.changes.some(c => c.seq === firstSeq && c.status === 'deleted'), '삭제 변경 누락');
    const all = (await api('GET', '/api/community/rooms/cat/messages', {token: B})).data.messages;
    const del = all.find(x => x.seq === firstSeq);
    expect(del.status === 'deleted' && del.body === '', '삭제된 본문이 남음');
    expect(all.find(x => x.replyTo?.seq === firstSeq).replyTo.preview === '삭제된 메시지입니다.', '답장 미리보기에 삭제 본문 남음');
  });
  await check(12, '차단: 차단한 사용자의 메시지·사진·미리보기가 보이지 않고, 해제하면 다시 보임', async () => {
    expect((await api('POST', '/api/community/blocks', {token: B, body: {userId: pb.id}})).status === 400, '자기 차단 허용');
    expect((await api('POST', '/api/community/blocks', {token: B, body: {userId: pa.id}})).status === 201, '차단 실패');
    await send(A, 'cat', '차단 확인용 메시지');
    const msgs = (await api('GET', '/api/community/rooms/cat/messages', {token: B})).data.messages;
    expect(!msgs.some(x => x.author.id === pa.id), '차단한 사용자 메시지 노출');
    const room = (await api('GET', '/api/community/rooms', {token: B})).data.rooms.find(x => x.id === 'cat');
    expect(room.lastMessage.preview === '차단한 사용자의 메시지입니다.', '목록 미리보기 노출: ' + room.lastMessage.preview);
    const me = (await api('GET', '/api/community/me', {token: B})).data;
    expect(me.blocked.length === 1 && me.blocked[0].nickname === '나비맘', '차단 목록 오류');
    await api('DELETE', '/api/community/blocks/' + pa.id, {token: B});
    expect((await api('GET', '/api/community/rooms/cat/messages', {token: B})).data.messages.some(x => x.author.id === pa.id), '차단 해제 후에도 안 보임');
  });
  let imageId;
  await check(13, '사진: JPEG만 허용, 위치정보(EXIF) 제거, 권한 확인', async () => {
    cool();
    const png = await api('POST', '/api/community/rooms/cat/images', {token: A, raw: Buffer.from('89504e470d0a1a0a', 'hex'), type: 'image/png'});
    expect(png.status === 415, 'PNG 허용');
    const fake = await api('POST', '/api/community/rooms/cat/images', {token: A, raw: Buffer.from('<svg onload=alert(1)>'), type: 'image/jpeg'});
    expect(fake.status === 415, 'JPEG가 아닌 파일 허용');
    const notMember = await api('POST', '/api/community/rooms/dog/images', {token: A, raw: EXIF_JPEG});
    expect(notMember.status === 403, '참여하지 않은 방에 사진 업로드 허용');
    const up = await api('POST', '/api/community/rooms/cat/images', {token: A, raw: EXIF_JPEG});
    expect(up.status === 201 && up.data.imageId, '업로드 실패 ' + up.status + ' ' + JSON.stringify(up.data));
    imageId = up.data.imageId;
    expect((await api('GET', '/api/community/images/' + imageId, {token: B})).status === 404, '보내기 전 사진이 남에게 보임');
    const own = await api('GET', '/api/community/images/' + imageId, {token: A});
    expect(own.status === 200 && !own.data.includes(Buffer.from('Exif')) && !own.data.includes(Buffer.from('TestCam')), 'EXIF가 남아 있음');
    expect(own.data[0] === 0xFF && own.data[1] === 0xD8 && own.data.at(-1) === 0xD9, '이미지 손상');
    const steal = await send(B, 'cat', '', {imageId});
    expect(steal.status === 404, '남의 사진 첨부 허용 ' + steal.status + ' ' + JSON.stringify(steal.data));
    const sent = await send(A, 'cat', '', {imageId});
    expect(sent.status === 201 && sent.data.message.image === imageId, '사진 메시지 실패');
    expect((await api('GET', '/api/community/images/' + imageId, {token: B})).status === 200, '참여자가 사진을 못 봄');
    expect((await api('GET', '/api/community/images/' + imageId)).status === 401, '비로그인 사진 열람 허용');
    await api('POST', '/api/community/blocks', {token: C, body: {userId: pa.id}});
    expect((await api('GET', '/api/community/images/' + imageId, {token: C})).status === 404, '차단한 사용자 사진 노출');
    await api('DELETE', '/api/community/blocks/' + pa.id, {token: C});
    expect((await api('PUT', '/api/community/profile/avatar', {token: B, raw: EXIF_JPEG})).status === 200, '프로필 사진 실패');
    const av = await api('GET', '/api/community/avatars/' + pb.id, {token: A});
    expect(av.status === 200 && !av.data.includes(Buffer.from('Exif')), '프로필 사진 조회 실패');
  });
  await check(14, '신고 3건이면 자동 숨김, 관리자 확인·숨김·복구·이용 제한', async () => {
    cool();
    const tr = await send(A, 'cat', '신고 대상 테스트 메시지');
    expect(tr.status === 201, '신고 대상 전송 실패 ' + tr.status + ' ' + JSON.stringify(tr.data));
    const target = tr.data.message.seq;
    expect((await api('POST', `/api/community/messages/${target}/report`, {token: A, body: {reason: 'spam'}})).status === 400, '내 메시지 신고 허용');
    expect((await api('POST', `/api/community/messages/${target}/report`, {token: B, body: {reason: 'bad'}})).status === 400, '없는 사유 허용');
    expect((await api('POST', `/api/community/messages/${target}/report`, {token: B, body: {reason: 'spam'}})).status === 201, '신고 실패');
    expect((await api('POST', `/api/community/messages/${target}/report`, {token: B, body: {reason: 'spam'}})).status === 409, '중복 신고 허용');
    await api('PUT', '/api/community/profile', {token: D, body: {nickname: '보리누나'}});
    await api('POST', `/api/community/messages/${target}/report`, {token: C, body: {reason: 'abuse', detail: '불쾌함'}});
    const third = await api('POST', `/api/community/messages/${target}/report`, {token: D, body: {reason: 'privacy'}});
    expect(third.data.hidden === true, '3건 자동 숨김 안 됨');
    const seen = (await api('GET', '/api/community/rooms/cat/messages', {token: B})).data.messages.find(x => x.seq === target);
    expect(seen.status === 'hidden' && seen.body === '', '숨김 본문 노출');
    expect((await api('GET', '/api/admin/community/reports', {token: A})).status === 401, '보호자가 관리자 API 접근');
    const admin = (await api('POST', '/api/admin/login', {body: {pin: ADMIN_PIN}})).data.token;
    const list = (await api('GET', '/api/admin/community/reports', {token: admin})).data.reports;
    const item = list.find(x => x.seq === target);
    expect(item && item.reports === 3 && item.body === '신고 대상 테스트 메시지' && item.author.nickname === '나비맘', '관리자 신고 목록 오류');
    expect((await api('PATCH', '/api/admin/community/messages/' + target, {token: admin, body: {action: 'restore'}})).status === 200, '복구 실패');
    expect((await api('GET', '/api/community/rooms/cat/messages', {token: B})).data.messages.find(x => x.seq === target).status === 'visible', '복구 안 됨');
    expect((await api('PATCH', '/api/admin/community/messages/' + target, {token: admin, body: {action: 'hide'}})).status === 200, '숨김 실패');
    expect((await api('GET', '/api/community/rooms/cat/messages', {token: B})).data.messages.find(x => x.seq === target).status === 'hidden', '숨김 안 됨');
    expect((await api('POST', `/api/admin/community/users/${pa.id}/mute`, {token: admin, body: {hours: 24}})).status === 200, '이용 제한 실패');
    expect((await send(A, 'cat', '제한 중 전송 시도')).status === 403, '이용 제한 중 전송 허용');
    await api('POST', `/api/admin/community/users/${pa.id}/mute`, {token: admin, body: {hours: 0}});
    expect((await send(A, 'cat', '제한 해제 후 전송')).status === 201, '제한 해제 안 됨');
  });
  await check(15, '실시간 입장권은 해당 방·60초 안에서만 유효', async () => {
    const t = (await api('POST', '/api/community/rooms/cat/ws-ticket', {token: B})).data.ticket;
    let refused = false;
    try { const s = await openSocket('dog', t); s.ws.close(); } catch { refused = true; }
    expect(refused, '다른 방 입장권으로 연결됨');
    refused = false;
    try { const s = await openSocket('cat', 'forged.token'); s.ws.close(); } catch { refused = true; }
    expect(refused, '위조 입장권으로 연결됨');
  });
  await check(16, '대화방 나가기: 인원 감소, 이후 전송 차단, 기존 메시지는 유지', async () => {
    const before = (await api('GET', '/api/community/rooms')).data.rooms.find(x => x.id === 'cat').memberCount;
    const r = await api('POST', '/api/community/rooms/cat/leave', {token: C});
    expect(r.data.memberCount === before - 1, '인원 감소 안 됨');
    expect((await send(C, 'cat', '나간 뒤 전송')).status === 403, '나간 뒤 전송 허용');
    expect((await api('GET', '/api/community/rooms/cat/messages', {token: B})).data.messages.some(x => x.body === '재전송 확인'), '나간 사용자 메시지가 사라짐');
  });
  await check(17, '기존 핵심 API 영향 없음, 메시지·사진이 D1에 저장됨', async () => {
    expect((await api('GET', '/api/public/hospital-status')).status === 200, '병원 상태 API 오류');
    expect((await api('GET', '/api/auth/me', {token: A})).status === 200, '로그인 정보 API 오류');
    const rows = localSql("SELECT COUNT(*) n FROM community_messages WHERE room_id='cat'");
    expect(rows[0].n > 0, 'D1 저장 확인 실패');
    if (process.env.ZC_STORAGE !== 'r2') {
      const media = localSql("SELECT COUNT(*) n, MAX(bytes) b FROM community_media")[0];
      expect(media.n >= 2 && media.b > 0 && media.b <= 1000000, '사진이 D1에 저장되지 않음: ' + JSON.stringify(media));
    }
  });
  await check(18, '통합: 빠진 4개 방은 숨김만, 데이터 보존·신규 참여/작성 차단, 병원방은 ID·기록 유지', async () => {
    const rows = localSql(`SELECT id,active FROM community_rooms ORDER BY id`);
    expect(rows.length === 8, '대화방 행이 삭제됨: ' + rows.length);
    for (const id of LEGACY.retired) expect(rows.find(x => x.id === id)?.active === 0, id + ' 비노출 처리 안 됨');
    const kept = localSql(`SELECT (SELECT COUNT(*) FROM community_messages WHERE room_id='health' AND body='${LEGACY.healthText}') msg,(SELECT COUNT(*) FROM community_members WHERE room_id='health') mem`)[0];
    expect(kept.msg === 1 && kept.mem === 1, '빠진 방의 메시지·참여자 삭제됨: ' + JSON.stringify(kept));
    for (const id of LEGACY.retired) {
      for (const [m, u, b] of [['GET', `/api/community/rooms/${id}/messages`], ['POST', `/api/community/rooms/${id}/join`, {}], ['POST', `/api/community/rooms/${id}/messages`, {body: '통합 후 전송', clientId: uid()}], ['POST', `/api/community/rooms/${id}/ws-ticket`, {}], ['POST', `/api/community/rooms/${id}/images`]]) {
        const r = b === undefined && m === 'POST' ? await api(m, u, {token: A, raw: EXIF_JPEG}) : await api(m, u, {token: A, body: b});
        expect(r.status === 404, `${m} ${u} → ${r.status}`);
      }
    }
    expect(localSql(`SELECT COUNT(*) n FROM community_messages WHERE room_id IN ('all','health','food','region-cheongju') AND body='통합 후 전송'`)[0].n === 0, '빠진 방에 메시지가 저장됨');
    expect(localSql(`SELECT COUNT(*) n FROM community_members WHERE room_id IN ('all','health','food','region-cheongju') AND owner_id<>'${LEGACY.owner}'`)[0].n === 0, '빠진 방에 새 참여자가 생김');
    expect((await api('POST', '/api/community/rooms/vet-review/join', {token: A})).status === 200, '병원방 참여 실패');
    const msgs = (await api('GET', '/api/community/rooms/vet-review/messages', {token: A})).data.messages;
    expect(msgs.some(x => x.body === LEGACY.vetText), '병원방 기존 메시지가 보이지 않음');
    await cool();
    const sent = await send(A, 'vet-review', '병원방 새 메시지');
    expect(sent.status === 201, '병원방 전송 실패 ' + sent.status + ' ' + JSON.stringify(sent.data));
    expect((await api('POST', '/api/community/rooms/vet-review/leave', {token: A})).data.memberCount === 1, '병원방 나가기 후 인원 불일치');
    expect(localSql(`SELECT COUNT(*) n FROM community_members WHERE room_id='vet-review' AND owner_id='${LEGACY.owner}'`)[0].n === 1, '병원방 기존 참여자 유실');
  });
  try { sock?.ws.close(); } catch {}
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 통과`);
  if (failed.length) process.exitCode = 1;
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(stopServer);
