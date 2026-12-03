// '잃어버린 아이 찾기' 게시판 API 자동 테스트 (2026-12-03)
// - worker.js를 wrangler dev --local로 띄우고 로컬 D1에서만 실행합니다. 운영 DB(--remote)에는 접속하지 않습니다.
// - 테스트 중에 만든 글은 임시 폴더의 로컬 D1에만 있고, 끝나면 폴더째 지웁니다.
// 실행: node tests/lost-board-flow.mjs
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.ZENO_TEST_PORT || 8799);
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-lost-test-'));
const WRANGLER = path.join(ROOT, 'node_modules', '.bin', 'wrangler');
// 32x24 JPEG + EXIF(카메라·GPS) — 위치정보 제거 확인용
const EXIF_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QBsRXhpZgAATU0AKgAAAAgAAgEPAAIAAAAIAAAAJoglAAQAAAABAAAALgAAAABUZXN0Q2FtAAACAAEAAgAAAAJOAAAAAAIABQAAAAMAAABMAAAAAAAAACQAAAABAAAAAAAAAAEAAAAAAAAAAf/bAEMABgQFBgUEBgYFBgcHBggKEAoKCQkKFA4PDBAXFBgYFxQWFhodJR8aGyMcFhYgLCAjJicpKikZHy0wLSgwJSgpKP/bAEMBBwcHCggKEwoKEygaFhooKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKP/AABEIABgAIAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AOsooor6Y+eCiiigAooooAKKKKAP/9k=', 'base64');

const results = [];
async function check(no, title, fn) {
  const cur = {no, title, ok: true, note: ''};
  try { await fn(); } catch (err) { cur.ok = false; cur.note = err.message; }
  results.push(cur);
  console.log(`${cur.ok ? 'PASS' : 'FAIL'}  ${no}. ${title}${cur.ok ? '' : '\n      → ' + cur.note}`);
}
const expect = (c, m) => { if (!c) throw new Error(m); };
async function api(method, url, {token, body, raw} = {}) {
  const res = await fetch(BASE + url, {method,
    headers: {...(raw ? {'content-type': 'image/jpeg'} : {'content-type': 'application/json'}), ...(token ? {authorization: 'Bearer ' + token} : {})},
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body))});
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json().catch(() => null) : Buffer.from(await res.arrayBuffer());
  return {status: res.status, data, headers: res.headers};
}
const run = (cmd, args) => { const r = spawnSync(cmd, args, {cwd: ROOT, encoding: 'utf8'}); if (r.status !== 0) throw new Error(`${cmd} 실패\n${r.stdout}\n${r.stderr}`); return r.stdout; };
const cfg = () => path.join(PERSIST, 'wrangler.test.toml');
const sql = q => JSON.parse(run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--config', cfg(), '--local', '--persist-to', PERSIST, '--json', '--command', q]))[0].results;
let server;
async function start() {
  fs.writeFileSync(cfg(), fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8')
    .replace(/^main = "worker.js"$/m, `main = ${JSON.stringify(path.join(ROOT, 'worker.js'))}`)
    .replace(/^directory = "\.\/images\/feeds"$/m, `directory = ${JSON.stringify(path.join(ROOT, 'images', 'feeds'))}`));
  run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--config', cfg(), '--local', '--persist-to', PERSIST, '--file=schema.sql']);
  const vars = [['SESSION_SECRET', 'zeno-test-only-secret'], ['ADMIN_PIN', 'admin-test'], ['HOSPITAL_SOO_PIN', 'a'], ['HOSPITAL_NAEUM_PIN', 'b'], ['HOSPITAL_TPLUS_PIN', 'c']].flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  server = spawn(WRANGLER, ['dev', '--config', cfg(), '--local', '--persist-to', PERSIST, '--ip', '127.0.0.1', '--port', String(PORT), ...vars], {cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let log = ''; server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
  for (let i = 0; i < 90; i++) { await new Promise(r => setTimeout(r, 1000)); try { const r = await api('GET', '/api/ping'); if (r.status === 200 && r.data?.connected) return; } catch {} }
  throw new Error('로컬 서버가 시작되지 않았습니다.\n' + log.slice(-3000));
}
const stop = () => { if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} } fs.rmSync(PERSIST, {recursive: true, force: true}); };
async function register(name) {
  const r = await api('POST', '/api/auth/register', {body: {username: name, password: 'test-password-' + name, displayName: name}});
  expect(r.status === 201, '가입 실패 ' + r.status); return r.data.token;
}
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const post = (photos, extra = {}) => ({kind: 'missing', species: 'cat', name: '노아', breed: '코리안 숏헤어', sex: 'male', neutered: 'yes', age: '3살', eventDate: today,
  sido: '충청북도', sigungu: '청주시', place: '흥덕구 복대동 공원 근처', features: '회색 줄무늬, 왼쪽 귀 끝 잘림', behavior: '겁이 많아 숨어 있을 수 있어요', wear: 'collar', description: '빨간 목걸이를 하고 있어요.', photos, ...extra});

async function main() {
  await start();
  console.log('로컬 서버 준비 완료 (로컬 D1 전용)\n');
  const A = await register('lost_owner_a'), B = await register('lost_owner_b');
  let photo, missingId, protectId, sightingId;

  await check(1, '처음 상태: 실제 데이터만 — 게시글 0건, 임의 숫자 없음', async () => {
    for (const kind of ['missing', 'protecting']) {
      const r = await api('GET', '/api/lost/posts?kind=' + kind);
      expect(r.status === 200 && r.data.total === 0 && r.data.items.length === 0, kind + ' ' + JSON.stringify(r.data));
    }
  });
  await check(2, '비로그인 등록·사진 업로드 차단', async () => {
    expect((await api('POST', '/api/lost/posts', {body: post([])})).status === 401, '글 등록 401 아님');
    expect((await api('POST', '/api/lost/media', {raw: EXIF_JPEG})).status === 401, '사진 401 아님');
  });
  await check(3, '사진 업로드: 위치정보(EXIF) 제거, 글에 붙기 전에는 공개 안 됨', async () => {
    const r = await api('POST', '/api/lost/media', {token: A, raw: EXIF_JPEG});
    expect(r.status === 200 && r.data.id, '업로드 실패 ' + r.status + JSON.stringify(r.data));
    photo = r.data.id;
    expect((await api('GET', '/api/lost/media/' + photo)).status === 404, '글에 붙지 않은 사진이 공개됨');
    expect((await api('POST', '/api/lost/media', {token: A, raw: Buffer.from('not-jpeg')})).status === 415, 'JPEG 아닌 파일 허용');
  });
  await check(4, '실종 글 등록 + 개인정보(전화번호·동호수·링크) 차단 + 필수값 검사', async () => {
    expect((await api('POST', '/api/lost/posts', {token: A, body: post([photo], {description: '연락 010-1234-5678'})})).status === 400, '전화번호 허용');
    expect((await api('POST', '/api/lost/posts', {token: A, body: post([photo], {place: '복대동 101동 1203호'})})).status === 400, '동·호수 허용');
    expect((await api('POST', '/api/lost/posts', {token: A, body: post([photo], {description: 'https://x.kr'})})).status === 400, '링크 허용');
    expect((await api('POST', '/api/lost/posts', {token: A, body: post([])})).status === 400, '사진 없이 등록됨');
    expect((await api('POST', '/api/lost/posts', {token: A, body: post([photo], {name: ''})})).status === 400, '실종 글 이름 없이 등록됨');
    expect((await api('POST', '/api/lost/posts', {token: A, body: post([photo], {eventDate: '2999-01-01'})})).status === 400, '미래 날짜 허용');
    expect((await api('POST', '/api/lost/posts', {token: A, body: post([photo], {sido: '충청북도', sigungu: '없는시'})})).status === 400, '없는 지역 허용');
    const r = await api('POST', '/api/lost/posts', {token: A, body: post([photo])});
    expect(r.status === 201, '등록 실패 ' + r.status + JSON.stringify(r.data));
    missingId = r.data.post.id;
    const img = await api('GET', '/api/lost/media/' + photo);
    expect(img.status === 200 && img.headers.get('content-type') === 'image/jpeg', '사진 공개 실패');
    expect(!img.data.includes(Buffer.from('TestCam')), 'EXIF가 남아 있음');
  });
  await check(5, '다른 사람의 사진 id로는 글을 만들 수 없음', async () => {
    const mine = (await api('POST', '/api/lost/media', {token: A, raw: EXIF_JPEG})).data.id;
    const r = await api('POST', '/api/lost/posts', {token: B, body: post([mine], {kind: 'protecting', name: ''})});
    expect(r.status === 400, '남의 사진 사용됨 ' + r.status);
  });
  await check(6, '보호 중인 아이 등록(이름 없어도 됨) — 탭별로 분리되어 보임', async () => {
    const ph = (await api('POST', '/api/lost/media', {token: B, raw: EXIF_JPEG})).data.id;
    const r = await api('POST', '/api/lost/posts', {token: B, body: post([ph], {kind: 'protecting', species: 'dog', name: '', breed: '믹스견', sex: 'female', place: '상당구 용암동 산책로', features: '흰색, 파란 하네스'})});
    expect(r.status === 201, '등록 실패 ' + JSON.stringify(r.data));
    protectId = r.data.post.id;
    const m = await api('GET', '/api/lost/posts?kind=missing'), p = await api('GET', '/api/lost/posts?kind=protecting');
    expect(m.data.total === 1 && m.data.items[0].id === missingId, '실종 목록 불일치');
    expect(p.data.total === 1 && p.data.items[0].id === protectId, '보호 목록 불일치');
    expect(!('place' in m.data.items[0]) && !('description' in m.data.items[0]), '목록에 상세 장소·설명 노출');
    expect(!JSON.stringify(m.data).includes('owner_id') && !JSON.stringify(m.data).includes('lost_owner'), '목록에 작성자 정보 노출');
  });
  await check(7, '필터: 동물 종류·지역(시도/시군구)·정렬', async () => {
    expect((await api('GET', '/api/lost/posts?kind=missing&species=dog')).data.total === 0, '종류 필터');
    expect((await api('GET', '/api/lost/posts?kind=missing&species=cat')).data.total === 1, '종류 필터(고양이)');
    expect((await api('GET', '/api/lost/posts?kind=missing&region=' + encodeURIComponent('충청북도|청주시'))).data.total === 1, '시군구 필터');
    expect((await api('GET', '/api/lost/posts?kind=missing&region=' + encodeURIComponent('충청북도|충주시'))).data.total === 0, '다른 시군구');
    expect((await api('GET', '/api/lost/posts?kind=missing&region=' + encodeURIComponent('서울특별시'))).data.total === 0, '다른 시도');
    expect((await api('GET', '/api/lost/posts?kind=missing&region=' + encodeURIComponent('없는도'))).status === 400, '잘못된 지역 허용');
    expect((await api('GET', '/api/lost/posts?kind=missing&sort=event')).data.total === 1, '정렬');
  });
  await check(8, '상세: 비로그인 공개, 작성자 표시(mine)는 본인에게만', async () => {
    const pub = await api('GET', '/api/lost/posts/' + missingId);
    expect(pub.status === 200 && pub.data.post.place === '흥덕구 복대동 공원 근처' && pub.data.post.wear === 'collar', '상세 필드');
    expect(pub.data.post.mine === false, '비로그인 mine');
    expect((await api('GET', '/api/lost/posts/' + missingId, {token: A})).data.post.mine === true, '작성자 mine');
  });
  await check(9, '목격 제보: 다른 보호자만, 연락처는 작성자에게만', async () => {
    expect((await api('POST', `/api/lost/posts/${missingId}/sightings`, {body: {date: today, place: '복대동', note: '봤어요'}})).status === 401, '비로그인 제보');
    expect((await api('POST', `/api/lost/posts/${missingId}/sightings`, {token: A, body: {date: today, place: '복대동', note: '봤어요'}})).status === 403, '내 글 제보 허용');
    expect((await api('POST', `/api/lost/posts/${missingId}/sightings`, {token: B, body: {date: today, place: '복대동', note: '전화 010-1111-2222'}})).status === 400, '내용에 전화번호 허용');
    const r = await api('POST', `/api/lost/posts/${missingId}/sightings`, {token: B, body: {date: today, time: '19:30', place: '복대동 편의점 앞', note: '회색 고양이가 차 밑에 있었어요', contact: '010-1111-2222'}});
    expect(r.status === 201, '제보 실패 ' + JSON.stringify(r.data)); sightingId = r.data.id;
    const pub = await api('GET', '/api/lost/posts/' + missingId);
    expect(pub.data.sightings.length === 1 && pub.data.sightings[0].contact === undefined, '비로그인에게 연락처 노출');
    const author = await api('GET', '/api/lost/posts/' + missingId, {token: A});
    expect(author.data.sightings[0].contact === '010-1111-2222', '작성자에게 연락처 안 보임');
    const reporter = await api('GET', '/api/lost/posts/' + missingId, {token: B});
    expect(reporter.data.sightings[0].mine === true && reporter.data.sightings[0].contact === undefined, '제보자 화면');
  });
  await check(10, '보호 중인 아이 글의 제보는 작성자·제보자만 봄', async () => {
    const r = await api('POST', `/api/lost/posts/${protectId}/sightings`, {token: A, body: {date: today, note: '우리 동네 아이 같아요'}});
    expect(r.status === 201, '제보 실패 ' + JSON.stringify(r.data));
    expect((await api('GET', '/api/lost/posts/' + protectId)).data.sightings.length === 0, '비로그인에게 보임');
    expect((await api('GET', '/api/lost/posts/' + protectId, {token: B})).data.sightings.length === 1, '작성자에게 안 보임');
    expect((await api('GET', '/api/lost/posts/' + protectId, {token: A})).data.sightings.length === 1, '제보자에게 안 보임');
  });
  await check(11, '수정: 작성자만, 사진 교체 시 이전 사진 삭제', async () => {
    const ph2 = (await api('POST', '/api/lost/media', {token: A, raw: EXIF_JPEG})).data.id;
    expect((await api('PUT', '/api/lost/posts/' + missingId, {token: B, body: post([ph2])})).status === 403, '남의 글 수정');
    const r = await api('PUT', '/api/lost/posts/' + missingId, {token: A, body: post([ph2], {features: '회색 줄무늬, 꼬리 짧음', kind: 'protecting'})});
    expect(r.status === 200 && r.data.post.features === '회색 줄무늬, 꼬리 짧음', '수정 실패 ' + JSON.stringify(r.data));
    expect(r.data.post.kind === 'missing', '수정으로 글 종류가 바뀜');
    expect((await api('GET', '/api/lost/media/' + photo)).status === 404, '이전 사진이 남아 있음');
    expect(sql(`SELECT COUNT(*) n FROM lost_media WHERE id='${photo}'`)[0].n === 0, '이전 사진 DB에 남음');
  });
  await check(12, "찾기 완료: '가족에게 돌아갔어요' 상태, 진행 중 목록에서 제외, 상세는 유지", async () => {
    expect((await api('POST', `/api/lost/posts/${missingId}/resolve`, {token: B})).status === 403, '남이 완료 처리');
    const r = await api('POST', `/api/lost/posts/${missingId}/resolve`, {token: A});
    expect(r.status === 200 && r.data.post.status === 'reunited', '완료 실패');
    expect((await api('GET', '/api/lost/posts?kind=missing')).data.total === 0, '완료 글이 목록에 남음');
    expect((await api('GET', '/api/lost/posts/' + missingId)).data.post.status === 'reunited', '상세 상태');
    expect((await api('POST', `/api/lost/posts/${missingId}/sightings`, {token: B, body: {date: today, place: 'x', note: '또 봤어요'}})).status === 404, '완료 글에 제보 가능');
  });
  await check(13, '제보 삭제(제보자) · 글 삭제(작성자): 사진·연락처 정리, 기록 행은 보존', async () => {
    expect((await api('DELETE', '/api/lost/sightings/' + sightingId, {token: B})).status === 200, '제보 삭제 실패');
    expect((await api('DELETE', '/api/lost/posts/' + protectId, {token: A})).status === 403, '남의 글 삭제');
    expect((await api('DELETE', '/api/lost/posts/' + protectId, {token: B})).status === 200, '글 삭제 실패');
    expect((await api('GET', '/api/lost/posts/' + protectId)).status === 404, '삭제 글 상세 공개');
    expect((await api('GET', '/api/lost/posts?kind=protecting')).data.total === 0, '삭제 글 목록 노출');
    const row = sql(`SELECT status FROM lost_posts WHERE id='${protectId}'`)[0];
    expect(row?.status === 'deleted', '행이 지워짐(보존 안 됨)');
    expect(sql(`SELECT COUNT(*) n FROM lost_media WHERE post_id='${protectId}'`)[0].n === 0, '삭제 글 사진 남음');
    expect(sql(`SELECT COUNT(*) n FROM lost_sightings WHERE post_id='${protectId}' AND contact<>''`)[0].n === 0, '삭제 글 연락처 남음');
  });
  await check(14, '기존 기능 영향 없음: 공공데이터 보호동물 API·핑 정상', async () => {
    const r = await api('GET', '/api/public/lost-pets');
    expect(r.status === 200 && r.data.reason === 'not-configured', '공공데이터 API 응답 ' + JSON.stringify(r.data));
    expect((await api('GET', '/api/ping')).data.connected === true, 'ping');
  });

  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 통과`);
  if (failed.length) process.exitCode = 1;
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(stop);
