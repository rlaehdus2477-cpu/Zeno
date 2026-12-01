// 처방식 재고 문의 개편(2026-12-01) 기존 데이터 호환 테스트
// - 개편 전 rx_requests 구조(answer/needed_by/answered_at 없음, rx_settings 없음)로 임시 로컬 D1을 만들고
//   개편 전 기록(확보 완료·수령 완료·거절·대기)을 넣은 뒤, 새 worker.js가 기록을 그대로 유지하는지 확인합니다.
// - 운영 데이터베이스(--remote)에는 접속하지 않습니다.
// 실행: node tests/rx-legacy-migration.mjs
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.ZENO_RX_LEGACY_PORT || 8799);
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-rx-legacy-'));
const WRANGLER = path.join(ROOT, 'node_modules', '.bin', 'wrangler');
const PIN = 'soo-legacy-test-pin';

function expect(c, m) { if (!c) throw new Error(m); }
async function api(method, url, {token, body} = {}) {
  const res = await fetch(BASE + url, {method, headers: {'content-type': 'application/json', ...(token ? {authorization: 'Bearer ' + token} : {})}, body: body === undefined ? undefined : JSON.stringify(body)});
  let data = null; try { data = await res.json(); } catch {}
  return {status: res.status, data};
}
function wr(args) {
  const r = spawnSync(WRANGLER, args, {cwd: ROOT, encoding: 'utf8'});
  if (r.status !== 0) throw new Error(args.join(' ') + '\n' + r.stdout + r.stderr);
  return r.stdout;
}
const sql = c => JSON.parse(wr(['d1', 'execute', 'zeno-live-db', '--local', '--persist-to', PERSIST, '--json', '--command', c]))[0]?.results || [];

// 개편 전 구조: 현재 schema.sql에서 새 컬럼과 rx_settings만 뺍니다.
let schema = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
schema = schema.replace(/,\n  answer TEXT NOT NULL DEFAULT '',\n  needed_by TEXT NOT NULL DEFAULT '',\n  answered_at TEXT\n\);/, '\n);')
  .replace(/-- 2026-12-01 병원별[^\n]*\nCREATE TABLE IF NOT EXISTS rx_settings \([\s\S]*?\);\n?/, '');
if (schema.includes('answered_at') || schema.includes('rx_settings')) throw new Error('개편 전 구조를 만들지 못했습니다.');
const OLD = path.join(PERSIST, 'old-schema.sql');
fs.writeFileSync(OLD, schema);

let server, failed = 0;
const step = async (name, fn) => { try { await fn(); console.log('PASS  ' + name); } catch (e) { failed++; console.log('FAIL  ' + name + '\n      → ' + e.message); } };
try {
  wr(['d1', 'execute', 'zeno-live-db', '--local', '--persist-to', PERSIST, '--file=' + OLD]);
  expect(!sql('PRAGMA table_info(rx_requests)').some(c => c.name === 'answer'), '개편 전 구조가 아님');
  server = spawn(WRANGLER, ['dev', '--local', '--persist-to', PERSIST, '--ip', '127.0.0.1', '--port', String(PORT), '--var', 'SESSION_SECRET:zeno-legacy-test', '--var', 'HOSPITAL_SOO_PIN:' + PIN], {cwd: ROOT, detached: true, stdio: 'ignore'});
  for (let i = 0; i < 90; i++) { await new Promise(r => setTimeout(r, 1000)); try { if ((await api('GET', '/api/ping')).status === 200) break; } catch {} }
  const owner = (await api('POST', '/api/auth/register', {body: {username: 'legacyowner1', password: 'test-password-leg1', displayName: '기존보호자'}})).data;
  const H = (await api('POST', '/api/login', {body: {hospitalId: 'soo', pin: PIN}})).data.token;
  const o = owner.owner.id, t = new Date(Date.now() - 2 * 86400e3).toISOString(), vb = new Date(Date.now() + 9 * 3600e3 + 2 * 86400e3).toISOString().slice(0, 10);
  // 새 worker가 rx API를 한 번도 처리하기 전에 개편 전 기록을 넣습니다.
  sql(`INSERT INTO rx_stock VALUES('soo','rc-cat-renal-select-dry','로얄캐닌 캣 레날 셀렉트','로얄캐닌','건식','in','${t}','${t}')`);
  sql(`INSERT INTO rx_requests(id,owner_id,hospital_id,product_id,product_name,pet_name,quantity,owner_note,status,available_qty,visit_by,hospital_note,created_at,updated_at) VALUES
    ('legacy-accepted-1','${o}','soo','rc-cat-renal-select-dry','로얄캐닌 캣 레날 셀렉트','노아',2,'','accepted',2,'${vb}','접수처에서 이름 말씀해 주세요','${t}','${t}'),
    ('legacy-picked-01','${o}','soo','rc-cat-renal-select-dry','로얄캐닌 캣 레날 셀렉트','노아',1,'','picked_up',1,'${vb}','','${t}','${t}'),
    ('legacy-rejected1','${o}','soo','rc-cat-renal-select-dry','로얄캐닌 캣 레날 셀렉트','노아',1,'','rejected',NULL,'','다음 주 입고 예정','${t}','${t}'),
    ('legacy-pending-1','${o}','soo','rc-cat-renal-select-dry','로얄캐닌 캣 레날 셀렉트','노아',1,'토요일 방문','pending',NULL,'','','${t}','${t}')`);

  await step('L1. 첫 요청 때 컬럼만 추가되고 기존 기록 4건 유지', async () => {
    const r = await api('GET', '/api/hospital/rx', {token: H});
    expect(r.status === 200, '병원 화면 조회 실패 ' + JSON.stringify(r.data));
    const cols = sql('PRAGMA table_info(rx_requests)').map(c => c.name);
    expect(['answer', 'needed_by', 'answered_at'].every(c => cols.includes(c)), '컬럼 추가 실패 ' + cols);
    expect(sql('SELECT COUNT(*) n FROM rx_requests')[0].n === 4, '기존 기록 수가 바뀜');
    const byId = Object.fromEntries(r.data.requests.map(q => [q.id, q]));
    expect(byId['legacy-accepted-1']?.held === true && byId['legacy-accepted-1'].availableQty === 2 && byId['legacy-accepted-1'].visitBy === vb, '기존 확보 기록이 확보로 안 보임');
    expect(byId['legacy-picked-01']?.status === 'picked_up' && byId['legacy-picked-01'].held === true, '기존 수령 완료 기록 변경');
    expect(byId['legacy-rejected1']?.status === 'rejected' && byId['legacy-rejected1'].answer === '' && byId['legacy-rejected1'].hospitalNote === '다음 주 입고 예정', '기존 거절 기록 변경');
    expect(r.data.settings.holdEnabled === false, '따로 빼 두기 기본값이 꺼짐이 아님');
  });
  await step('L2. 기존 확보 기록은 수령 완료 처리 가능, 기존 대기 문의는 한 번 누름으로 답변 가능', async () => {
    const p = await api('PATCH', '/api/hospital/rx/requests/legacy-accepted-1', {token: H, body: {action: 'picked_up'}});
    expect(p.status === 200 && p.data.status === 'picked_up', '기존 확보 기록 수령 완료 실패');
    const a = await api('PATCH', '/api/hospital/rx/requests/legacy-pending-1', {token: H, body: {action: 'answer', answer: 'low'}});
    expect(a.status === 200 && a.data.answer === 'low' && a.data.held === false, '기존 대기 문의 답변 실패');
  });
  await step('L3. 보호자 기록에서 기존 기록 그대로 보임', async () => {
    const r = await api('GET', '/api/pass/rx', {token: owner.token});
    expect(r.status === 200 && r.data.requests.length === 4, '보호자 기록 수 ' + r.data?.requests?.length);
    expect(r.data.requests.find(q => q.id === 'legacy-rejected1')?.status === 'rejected', '보호자 거절 기록 변경');
  });
} finally {
  if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} }
  fs.rmSync(PERSIST, {recursive: true, force: true});
}
console.log(failed ? `결과: 실패 ${failed}건` : '결과: 모두 통과');
process.exit(failed ? 1 : 0);
