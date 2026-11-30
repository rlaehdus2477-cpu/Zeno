// 반려동물 성별 → 맞춤 영양 관리 요약 줄 자동 테스트 (2026-11-30)
// - worker.js를 wrangler dev --local로 띄우고, 임시 로컬 D1에서만 실행합니다(운영 DB 접속 없음).
// - 비밀번호·비밀키는 테스트 전용 가짜 값입니다.
// 실행: node tests/pet-sex-nutrition.mjs
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';

const PORT = Number(process.env.ZENO_SEX_TEST_PORT || 8797);
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-sex-d1-'));
const WRANGLER = path.join(ROOT, 'node_modules', '.bin', 'wrangler');
const SHOTS = path.join(ROOT, 'screenshots', 'pet-sex');

const results = [];
async function check(no, title, fn) {
  const cur = {no, title, ok: true, notes: []};
  try { await fn(); } catch (err) { cur.ok = false; cur.notes.push(err.message); }
  results.push(cur);
  console.log(`${cur.ok ? 'PASS' : 'FAIL'}  ${no}. ${title}${cur.ok ? '' : '\n      → ' + cur.notes.join('\n      → ')}`);
}
function expect(cond, message) { if (!cond) throw new Error(message); }
async function api(method, url, {token, body} = {}) {
  const res = await fetch(BASE + url, {method, headers: {'content-type': 'application/json', ...(token ? {authorization: 'Bearer ' + token} : {})}, body: body === undefined ? undefined : JSON.stringify(body)});
  let data = null; try { data = await res.json(); } catch {}
  return {status: res.status, data};
}
let server;
async function startServer() {
  const r = spawnSync(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--local', '--persist-to', PERSIST, '--file=schema.sql'], {cwd: ROOT, encoding: 'utf8'});
  if (r.status !== 0) throw new Error('schema 실패\n' + r.stderr);
  server = spawn(WRANGLER, ['dev', '--local', '--persist-to', PERSIST, '--ip', '127.0.0.1', '--port', String(PORT), ...[['SESSION_SECRET', 'zeno-sex-test-only-secret'], ['HOSPITAL_SOO_PIN', 'soo-test-pin'], ['HOSPITAL_NAEUM_PIN', 'naeum-test-pin'], ['HOSPITAL_TPLUS_PIN', 'tplus-test-pin']].flatMap(([k, v]) => ['--var', `${k}:${v}`])],
    {cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let log = ''; server.stdout.on('data', d => { log += d; }); server.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    try { const r = await api('GET', '/api/ping'); if (r.status === 200 && r.data?.connected) return; } catch {}
  }
  throw new Error('로컬 서버가 시작되지 않았습니다.\n' + log.slice(-3000));
}
function stopServer() { if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} } fs.rmSync(PERSIST, {recursive: true, force: true}); }

async function main() {
  await startServer();
  const reg = await api('POST', '/api/auth/register', {body: {username: 'sex_owner_a', password: 'test-password-sexa', displayName: '테스트'}});
  expect(reg.status === 201, '가입 실패 ' + JSON.stringify(reg));
  const token = reg.data.token;
  expect((await api('POST', '/api/pass/start', {token, body: {agree: true}})).status === 200, 'PASS 시작 실패');

  await check('S1', '서버: 기존 아이(성별 없음)는 그대로, 성별은 male/female만 저장', async () => {
    const legacy = {id: 'legacy1', name: '예전아이', species: '고양이', age: '7살', weight: '5kg'};
    expect((await api('PUT', '/api/profile', {token, body: {pets: [legacy], records: [], favorites: []}})).status === 200, '기존 형식 저장 실패');
    let p = (await api('GET', '/api/bootstrap', {token})).data;
    const got = (p.profile || p).pets[0];
    expect(got.name === '예전아이' && got.age === '7살' && got.weight === '5kg' && !('sex' in got), '기존 아이 데이터가 바뀜 ' + JSON.stringify(got));
    const bad = await api('PUT', '/api/profile', {token, body: {pets: [{...legacy, sex: '<b>x</b>'}], records: [], favorites: []}});
    expect(bad.status === 200, '잘못된 성별 값으로 저장 자체가 실패함');
    p = (await api('GET', '/api/bootstrap', {token})).data;
    expect(!('sex' in (p.profile || p).pets[0]), '허용되지 않은 성별 값이 저장됨');
    const n = (await api('GET', '/api/pass/nutrition', {token})).data;
    expect(n.pets[0].sex === '', '영양 API가 미입력 성별을 빈 값으로 주지 않음 ' + JSON.stringify(n.pets[0]));
  });

  const browser = await chromium.launch({headless: true});
  fs.mkdirSync(SHOTS, {recursive: true});
  try {
    const ctxB = await browser.newContext({viewport: {width: 390, height: 800}, isMobile: true, hasTouch: true, serviceWorkers: 'block'});
    await ctxB.addInitScript(t => { try { localStorage.setItem('zeno-owner-auth', t); } catch {} }, token);
    const page = await ctxB.newPage();
    const boot = async () => {
      await page.goto(BASE + '/owner', {waitUntil: 'domcontentloaded'});
      await page.waitForFunction(() => typeof state !== 'undefined' && state.profileLoaded && state.pets.length > 0, null, {timeout: 30000});
    };
    const openNutrition = async () => {
      await page.evaluate(() => { const z = zpState(); if (z.nu) z.nu.loaded = false; zpOpen('nutrition'); });
      await page.locator('.nu-personal-basics').first().waitFor({timeout: 20000});
    };
    const basics = () => page.locator('.nu-personal-basics > span').first().innerText();
    await boot();

    await check('S2', '등록 화면: 성별(선택) 수컷 입력 → 영양 요약 줄 "이름 · 수컷 · 나이 · 체중"', async () => {
      await page.evaluate(() => { navTo('pets'); openModal('pet'); });
      const form = page.locator('#pet-form');
      await form.locator('input[name="name"]').fill('김조림');
      await form.locator('select[name="species"]').selectOption('고양이');
      const opts = await form.locator('select[name="sex"] option').allInnerTexts();
      expect(JSON.stringify(opts) === JSON.stringify(['선택 안 함', '수컷', '암컷']), '성별 선택지 이상 ' + opts);
      await form.locator('select[name="sex"]').selectOption('male');
      await form.locator('input[name="age"]').fill('3살');
      await form.locator('input[name="weight"]').fill('4.2kg');
      await form.locator('button[type="submit"]').click();
      await page.waitForFunction(() => !state.profileSaving && state.pets.some(p => p.name === '김조림'), null, {timeout: 15000});
      await page.screenshot({path: path.join(SHOTS, '1-pets.png')});
      await openNutrition();
      await page.getByRole('combobox', {name: '반려동물 선택'}).selectOption({label: '김조림'});
      expect((await basics()) === '김조림 · 수컷 · 3살 · 4.2kg', '요약 줄 이상: ' + await basics());
      await page.screenshot({path: path.join(SHOTS, '2-nutrition-male.png')});
    });

    await check('S3', '새로고침 후에도 성별 유지', async () => {
      await boot();
      expect(await page.evaluate(() => state.pets.find(p => p.name === '김조림')?.sex) === 'male', '새로고침 후 성별이 없음');
      await openNutrition();
      await page.getByRole('combobox', {name: '반려동물 선택'}).selectOption({label: '김조림'});
      expect((await basics()) === '김조림 · 수컷 · 3살 · 4.2kg', '새로고침 후 요약 줄 이상: ' + await basics());
    });

    await check('S4', '아이 전환: 미입력 아이는 요약 줄에서 빠지고 상세에 "성별 미입력"', async () => {
      await page.getByRole('combobox', {name: '반려동물 선택'}).selectOption({label: '예전아이'});
      expect((await basics()) === '예전아이 · 7살 · 5kg', '미입력 아이 요약 줄 이상: ' + await basics());
      await page.locator('[data-zp="nu-profile-toggle"]').click();
      const detail = await page.locator('.nu-profile-data').innerText();
      expect(/성별\s*미입력/.test(detail), '상세에 성별 미입력 없음: ' + detail);
      expect(/중성화/.test(detail), '중성화 항목이 사라짐');
      await page.screenshot({path: path.join(SHOTS, '3-nutrition-unknown.png')});
      await page.getByRole('combobox', {name: '반려동물 선택'}).selectOption({label: '김조림'});
      expect((await basics()) === '김조림 · 수컷 · 3살 · 4.2kg', '다시 전환 시 성별이 안 바뀜: ' + await basics());
      const detail2 = await page.locator('.nu-profile-data').innerText().catch(() => '');
      if (detail2) expect(/성별\s*수컷/.test(detail2), '상세 성별 이상: ' + detail2);
    });

    await check('S5', '수정 화면: 예전아이 성별 암컷으로 변경 → 저장·새로고침 후 반영, 미입력으로 되돌리기', async () => {
      const id = await page.evaluate(() => state.pets.find(p => p.name === '예전아이').id);
      await page.evaluate(id => { navTo('pets'); openModal('pet-settings', id); }, id);
      await page.locator('#zeno-pet-sex').selectOption('female');
      await page.waitForTimeout(300);
      await page.waitForFunction(() => !state.profileSaving, null, {timeout: 15000});
      await page.screenshot({path: path.join(SHOTS, '4-pet-settings.png')});
      await boot();
      await openNutrition();
      await page.getByRole('combobox', {name: '반려동물 선택'}).selectOption({label: '예전아이'});
      expect((await basics()) === '예전아이 · 암컷 · 7살 · 5kg', '수정 후 요약 줄 이상: ' + await basics());
      await page.evaluate(id => { navTo('pets'); openModal('pet-settings', id); }, id);
      expect(await page.locator('#zeno-pet-sex').inputValue() === 'female', '수정 화면이 저장값을 보여 주지 않음');
      await page.locator('#zeno-pet-sex').selectOption('');
      await page.waitForTimeout(300);
      await page.waitForFunction(() => !state.profileSaving, null, {timeout: 15000});
      const p = (await api('GET', '/api/bootstrap', {token})).data;
      expect(!('sex' in (p.profile || p).pets.find(x => x.id === id)), '미입력으로 되돌리기 실패');
    });

    await check('S6', '성별은 AI 정렬 입력·텍스트 외 표시(아이콘)에 쓰지 않음', async () => {
      const owner = fs.readFileSync(path.join(ROOT, 'owner.html'), 'utf8'), worker = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8');
      const facts = worker.slice(worker.indexOf('function zpNuAiFacts'), worker.indexOf('function zpNuAiItem'));
      expect(facts && !/sex/.test(facts), 'AI 정렬 입력에 성별이 들어감');
      const sig = owner.slice(owner.indexOf('function zpNuAiSig'), owner.indexOf('function zpNuAiSig') + 400);
      expect(!/sex/.test(sig), 'AI 정렬 캐시 키에 성별이 들어감');
      expect(!/[♂♀]/.test(owner), '성별 아이콘이 들어감');
    });
  } finally { await browser.close(); }
}

try { await main(); } catch (err) { console.log('FAIL  준비 단계: ' + err.message); results.push({ok: false}); }
finally { stopServer(); }
const failed = results.filter(r => !r.ok).length;
console.log(`\n결과: ${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
