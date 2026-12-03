// '잃어버린 아이 찾기' 게시판 화면 E2E (2026-12-03)
// - worker.js를 wrangler dev --local로 띄우고(로컬 D1 전용), 실제 보호자 앱 화면을 갤럭시 S25+ 크기(384x832, DPR 3.75)로 엽니다.
// - 글 등록 → 목록 → 상세 → 다른 보호자의 목격 제보 → 작성자 연락처 확인 → 찾기 완료 → 목록 제외까지 확인합니다.
// 실행: node tests/lost-board-ui.mjs  (playwright 필요, PLAYWRIGHT_REQUIRE_FROM으로 위치 지정 가능)
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
let chromium;
try { ({chromium} = await import('playwright')); }
catch { ({chromium} = createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM || import.meta.url)('playwright')); }

const PORT = Number(process.env.ZENO_TEST_PORT || 8801);
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-lost-ui-'));
const WRANGLER = path.join(ROOT, 'node_modules', '.bin', 'wrangler');
const SHOTS = process.env.SCREENSHOT_DIR || path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, {recursive: true});
const cfg = path.join(PERSIST, 'wrangler.test.toml');
const run = (cmd, args) => { const r = spawnSync(cmd, args, {cwd: ROOT, encoding: 'utf8'}); if (r.status !== 0) throw new Error(`${cmd} 실패\n${r.stdout}\n${r.stderr}`); return r.stdout; };
let server;
async function start() {
  fs.writeFileSync(cfg, fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8')
    .replace(/^main = "worker.js"$/m, `main = ${JSON.stringify(path.join(ROOT, 'worker.js'))}`)
    .replace(/^directory = "\.\/images\/feeds"$/m, `directory = ${JSON.stringify(path.join(ROOT, 'images', 'feeds'))}`));
  run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--config', cfg, '--local', '--persist-to', PERSIST, '--file=schema.sql']);
  const vars = [['SESSION_SECRET', 'zeno-ui-test-secret'], ['ADMIN_PIN', 'x'], ['HOSPITAL_SOO_PIN', 'a'], ['HOSPITAL_NAEUM_PIN', 'b'], ['HOSPITAL_TPLUS_PIN', 'c']].flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  server = spawn(WRANGLER, ['dev', '--config', cfg, '--local', '--persist-to', PERSIST, '--ip', '127.0.0.1', '--port', String(PORT), ...vars], {cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let log = ''; server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
  for (let i = 0; i < 90; i++) { await new Promise(r => setTimeout(r, 1000)); try { const r = await fetch(BASE + '/api/ping'); if (r.ok) return; } catch {} }
  throw new Error('로컬 서버가 시작되지 않았습니다.\n' + log.slice(-3000));
}
async function register(name) {
  const r = await fetch(BASE + '/api/auth/register', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({username: name, password: 'test-password-' + name, displayName: name})});
  assert.equal(r.status, 201); return (await r.json()).token;
}
const results = [];
async function step(title, fn) {
  try { await fn(); results.push([true, title]); console.log('PASS  ' + title); }
  catch (err) { results.push([false, title]); console.log('FAIL  ' + title + '\n      → ' + err.message.split('\n')[0]); }
}
// 갤럭시 S25+ (1440x3120, 약 3.75배) → CSS 384x832
const VIEW = {viewport: {width: 384, height: 832}, deviceScaleFactor: 3.75, isMobile: true, hasTouch: true};
// 테스트용 사진: 브라우저 캔버스로 만든 JPEG
async function makeJpeg(page) {
  const b64 = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d'); g.fillStyle = '#9aa3ad'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#5b6470'; for (let i = 0; i < 12; i++) g.fillRect(0, i * 40, 640, 14); return c.toDataURL('image/jpeg', .8).split(',')[1]; });
  const file = path.join(PERSIST, 'pet.jpg'); fs.writeFileSync(file, Buffer.from(b64, 'base64')); return file;
}
async function openLost(page) {
  await page.goto(BASE + '/owner', {waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => typeof navTo === 'function');
  await page.evaluate(() => navTo('more'));
  await page.locator('[data-action="lost-pet-open"]').click();
  await page.waitForSelector('.zl3-list-view');
}
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function main() {
  await start();
  const A = await register('lost_ui_a'), B = await register('lost_ui_b');
  const browser = await chromium.launch({headless: true, executablePath: process.env.CHROME_PATH || undefined});
  const ctx = async token => { const c = await browser.newContext(VIEW); if (token) await c.addInitScript(t => localStorage.setItem('zeno-owner-auth', t), token); return c; };
  const errors = [];

  const guest = await (await ctx()).newPage(); guest.on('pageerror', e => errors.push(String(e)));
  await step('비로그인 첫 화면: 안내 64px 이내·탭 36px·필터 32px·텍스트 등록 버튼·빈 화면 문구·실제 건수 0', async () => {
    await openLost(guest);
    await guest.waitForSelector('.zl3-empty');
    const m = await guest.evaluate(() => {
      const q = s => document.querySelector(s), cs = s => getComputedStyle(q(s));
      const tabs = [...document.querySelectorAll('.zl3-tab')].map(t => t.getBoundingClientRect().width);
      const add = q('.zl3-add').getBoundingClientRect();
      return {intro: q('.zl3-intro').getBoundingClientRect().height, lead: [cs('.zl3-lead').fontSize, cs('.zl3-lead').fontWeight, q('.zl3-lead').textContent],
        desc: [cs('.zl3-desc').fontSize, q('.zl3-desc').textContent], title: q('.zl3-bar h1').textContent, tabs, tabText: [...document.querySelectorAll('.zl3-tab')].map(t => t.textContent),
        sel: q('.zl3-tab[aria-selected="true"]').textContent, selColor: cs('.zl3-tab[aria-selected="true"]').color,
        add: [add.height, cs('.zl3-add').backgroundColor, q('.zl3-add').textContent.trim(), q('.zl3-add').getAttribute('aria-label')], empty: q('.zl3-empty').textContent.trim(), count: q('.zl3-count').textContent.trim(),
        filters: [...document.querySelectorAll('.zl3-filters select')].map(s => [s.getBoundingClientRect().top, s.getBoundingClientRect().height, s.options[s.selectedIndex].text]),
        faces: [...document.querySelectorAll('.zl3-select-face')].map(f => [f.getBoundingClientRect().height, cs('.zl3-select-face').borderRadius, f.textContent]),
        tabBox: [q('.zl3-tabs').getBoundingClientRect().height, cs('.zl3-tab').fontSize, cs('.zl3-tab[aria-selected="true"]').fontWeight, cs('.zl3-tab:not([aria-selected="true"])').fontWeight],
        underline: [q('.zl3-tab[aria-selected="true"]').getBoundingClientRect().width, getComputedStyle(q('.zl3-tab[aria-selected="true"]'), '::after').width, getComputedStyle(q('.zl3-tab[aria-selected="true"]'), '::after').height],
        countStyle: [cs('.zl3-count').fontSize, cs('.zl3-count').color],
        bg: getComputedStyle(document.body).backgroundColor, grad: [...document.querySelectorAll('.zl3 *')].some(n => getComputedStyle(n).backgroundImage.includes('gradient')), font: cs('.zl3').fontFamily};
    });
    assert.equal(m.title, '잃어버린 아이 찾기');
    assert.ok(m.intro <= 64, '안내 영역 높이 ' + m.intro);
    assert.deepEqual(m.lead, ['18px', '600', '다시 가족의 품으로']);
    assert.ok(m.desc[0] === '13px' && m.desc[1] === '소중한 아이가 가족에게 돌아갈 수 있도록 함께 찾아주세요.', '보조 문구 ' + m.desc);
    assert.deepEqual(m.tabText, ['찾고 있는 아이', '보호 중인 아이']);
    assert.ok(m.tabs.every(w => w < 120), '탭은 글자 너비 ' + m.tabs);
    assert.deepEqual(m.tabBox, [36, '14px', '600', '400'], '탭 크기');
    assert.ok(Math.abs(parseFloat(m.underline[1]) - m.underline[0]) < 1, '밑줄 = 글자 너비 ' + m.underline); assert.equal(m.underline[2], '2px');
    assert.equal(m.sel, '찾고 있는 아이'); assert.equal(m.selColor, 'rgb(35, 118, 229)');
    assert.deepEqual(m.add, [44, 'rgba(0, 0, 0, 0)', '+ 아이 등록', '실종된 아이 등록']);
    assert.equal(m.empty, '아직 등록된 아이가 없어요.');
    assert.equal(m.count, '보호자 등록 0건', '실제 건수'); assert.deepEqual(m.countStyle, ['13px', 'rgb(139, 149, 161)']);
    assert.equal(new Set(m.filters.map(f => Math.round(f[0]))).size, 1, '필터 한 줄');
    assert.ok(m.filters.every(f => f[1] >= 44), '필터 터치 영역');
    assert.ok(m.faces.every(f => f[0] === 32 && f[1] === '6px'), '필터 보이는 높이 ' + JSON.stringify(m.faces));
    assert.deepEqual(m.filters.map(f => f[2]), ['전국', '동물 전체', '최신순']); assert.deepEqual(m.faces.map(f => f[2]), ['전국', '동물 전체', '최신순']);
    assert.equal(m.bg, 'rgb(255, 255, 255)'); assert.equal(m.grad, false, '그라데이션');
    assert.ok(/Pretendard/.test(m.font), '글꼴 ' + m.font);
    assert.ok(await noOverflow(guest), '가로 스크롤');
    const text = await guest.locator('.zl3').innerText();
    for (const t of ['도움이 필요하신가요?', '동물보호센터 문의', '공식 실종 신고 안내', '공식 실종 신고를 대신하지 않아요']) assert.ok(text.includes(t), t);
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text), '이모지');
    await guest.screenshot({path: path.join(SHOTS, 'lost-01-list-empty.png'), fullPage: true});
  });
  await step('탭 전환: 보호 중인 아이 — 목록·등록 버튼·빈 문구 연동', async () => {
    await guest.locator('.zl3-tab[data-value="protecting"]').click();
    await guest.waitForFunction(() => document.querySelector('.zl3-count')?.textContent.trim() === '보호자 등록 0건');
    assert.equal((await guest.locator('.zl3-add').getAttribute('aria-label')), '보호 중인 아이 등록');
    assert.equal((await guest.locator('.zl3-list-view > .zl3-empty').innerText()).trim(), '아직 등록된 아이가 없어요.');
    await guest.screenshot({path: path.join(SHOTS, 'lost-02-protecting-empty.png'), fullPage: true});
  });
  await step('작은 화면(360px)에서도 필터 한 줄·가로 스크롤 없음·글자 잘림 없음', async () => {
    await guest.setViewportSize({width: 360, height: 780});
    const r = await guest.evaluate(() => ({tops: [...document.querySelectorAll('.zl3-filters select')].map(s => Math.round(s.getBoundingClientRect().top)), sortFits: [...document.querySelectorAll('.zl3-select-face')].every(f => f.scrollWidth <= f.clientWidth + 1), add: document.querySelector('.zl3-add').scrollWidth <= document.querySelector('.zl3-add').clientWidth + 1}));
    assert.equal(new Set(r.tops).size, 1, '필터 한 줄'); assert.ok(r.sortFits, '필터 글자 잘림'); assert.ok(r.add, '등록 버튼 글자 잘림');
    assert.ok(await noOverflow(guest), '가로 스크롤');
    await guest.screenshot({path: path.join(SHOTS, 'lost-02b-360.png')});
    await guest.setViewportSize(VIEW.viewport);
  });
  await step('불러오기 실패는 빈 화면과 구분 (다시 시도)', async () => {
    await guest.route('**/api/lost/posts?*', r => r.abort());
    await guest.evaluate(() => { zl.list.key = ''; zlLoadList(); });
    await guest.waitForSelector('.zl3-empty[role="alert"]');
    assert.ok((await guest.locator('.zl3-empty[role="alert"]').innerText()).includes('게시글을 불러오지 못했어요'));
    assert.equal((await guest.locator('.zl3-count').innerText()).trim(), '', '실패 시 숫자 없음');
    await guest.screenshot({path: path.join(SHOTS, 'lost-03-load-error.png')});
    await guest.unroute('**/api/lost/posts?*');
    await guest.locator('[data-zl="retry"]').click();
    await guest.waitForFunction(() => document.querySelector('.zl3-count')?.textContent.includes('0'));
  });
  // 2026-12-03: 로그인하지 않은 기기도 체험 계정이 자동 연결되어 바로 등록 화면이 열림
  await step('로그인 없이 등록 버튼 → 체험 계정으로 등록 화면', async () => {
    await guest.waitForFunction(() => !!state.ownerToken && !!state.owner?.guest);
    await guest.locator('.zl3-add').click();
    await guest.waitForSelector('#zl3-form');
    assert.notEqual(await guest.evaluate(() => state.page), 'login', '로그인 화면으로 이동함');
  });

  const pa = await (await ctx(A)).newPage(); pa.on('pageerror', e => errors.push(String(e)));
  let postId;
  await step('A: 실종된 아이 등록 (사진·필수값 검사·개인정보 차단 → 등록 → 상세)', async () => {
    await openLost(pa);
    await pa.locator('.zl3-add').click();
    await pa.waitForSelector('#zl3-form');
    await pa.screenshot({path: path.join(SHOTS, 'lost-04-form.png'), fullPage: true});
    await pa.locator('.zl3-submit').click();
    assert.ok((await pa.locator('.zl3-error').innerText()).includes('아이 사진'), '필수값 안내');
    await pa.locator('[data-zl-file]').setInputFiles(await makeJpeg(pa));
    await pa.waitForFunction(() => zl.form.photos.length === 1 && !zl.form.photos[0].busy && zl.form.photos[0].id);
    await pa.locator('.zl3-seg input[name="species"][value="cat"]').check({force: true});
    await pa.fill('#zl3-name', '노아'); await pa.fill('#zl3-breed', '코리안 숏헤어'); await pa.fill('#zl3-age', '3살');
    await pa.locator('.zl3-seg input[name="sex"][value="male"]').check({force: true});
    await pa.locator('.zl3-seg input[name="neutered"][value="yes"]').check({force: true});
    await pa.fill('#zl3-place', '흥덕구 복대동 공원 근처');
    await pa.fill('#zl3-features', '회색 줄무늬, 왼쪽 귀 끝이 잘림');
    await pa.fill('#zl3-behavior', '겁이 많아 부르면 숨어요');
    await pa.locator('.zl3-seg input[name="wear"][value="collar"]').check({force: true});
    await pa.fill('#zl3-description', '연락 010-1234-5678');
    await pa.locator('.zl3-submit').click();
    await pa.waitForFunction(() => document.querySelector('.zl3-error')?.textContent.includes('전화번호'));
    await pa.fill('#zl3-description', '빨간 목걸이를 하고 있어요.');
    await pa.locator('.zl3-submit').click();
    await pa.waitForSelector('.zl3-detail-view .zl3-head h2');
    postId = await pa.evaluate(() => zl.id);
    const t = await pa.locator('.zl3-detail-view').innerText();
    for (const s of ['실종', '노아', '고양이 · 코리안 숏헤어 · 수컷 · 3살', '마지막 목격 장소', '충북 청주시 흥덕구 복대동 공원 근처', '회색 줄무늬', '목걸이 착용', '중성화', '했어요', '빨간 목걸이', '게시글 공유하기']) assert.ok(t.includes(s), '상세 ' + s);
    assert.equal(await pa.locator('[data-zl="report"]').count(), 0, '내 글에는 제보 버튼 없음');
    assert.equal(await pa.locator('.zl3-author button').count(), 3, '수정·찾기 완료·삭제');
    await pa.waitForFunction(() => document.querySelector('.zl3-gallery img')?.naturalWidth > 0);
    await pa.screenshot({path: path.join(SHOTS, 'lost-05-detail-author.png')});
  });
  await step('A: 뒤로 가기 → 목록 1건, 사진 중심 행(80px·8px)·글자 크기', async () => {
    await pa.locator('.zl3-detail-view [data-zl="back"]').click();
    await pa.waitForFunction(() => document.querySelector('.zl3-count')?.textContent.trim() === '보호자 등록 1건');
    const r = await pa.evaluate(() => { const q = s => document.querySelector(s), cs = s => getComputedStyle(q(s)), ph = q('.zl3-photo').getBoundingClientRect();
      return {ph: [ph.width, ph.height, cs('.zl3-photo').borderRadius], name: [cs('.zl3-name').fontSize, cs('.zl3-name').fontWeight], sub: cs('.zl3-sub').fontSize, when: cs('.zl3-when').fontSize, feat: cs('.zl3-feat').fontSize,
        txt: q('.zl3-item').innerText.replace(/\s+/g, ' ').trim(), row: q('.zl3-item').getBoundingClientRect().height, chev: !!q('.zl3-item .zl3-chev'), icons: q('.zl3-when').querySelectorAll('svg').length}; });
    assert.deepEqual(r.ph, [80, 80, '8px']); assert.deepEqual(r.name, ['15px', '600']);
    assert.equal(r.sub, '13px'); assert.equal(r.when, '12px'); assert.equal(r.feat, '12px');
    assert.ok(r.chev && r.icons === 0, '화살표/장식 아이콘');
    assert.ok(r.txt.startsWith('실종 노아 내 글 코리안 숏헤어 · 수컷') && r.txt.includes('실종 · 청주시') && r.txt.includes('회색 줄무늬'), '행 ' + r.txt);
    assert.ok(!r.txt.includes('복대동'), '목록에 상세 장소 노출');
    assert.ok(r.row <= 112, '행 높이 ' + r.row);
    assert.ok(await noOverflow(pa));
    await pa.screenshot({path: path.join(SHOTS, 'lost-06-list-one.png'), fullPage: true});
  });
  await step('필터 연동: 강아지 → 0건(조건 초기화), 청주시 → 1건', async () => {
    await pa.selectOption('[data-zl-filter="species"]', 'dog');
    await pa.waitForFunction(() => document.querySelector('.zl3-count')?.textContent.trim() === '보호자 등록 0건');
    assert.ok((await pa.locator('.zl3-empty').innerText()).includes('조건에 맞는 아이가 없어요'));
    await pa.locator('[data-zl="reset"]').click();
    await pa.selectOption('[data-zl-filter="region"]', '충청북도|청주시');
    await pa.waitForFunction(() => document.querySelector('.zl3-count')?.textContent.trim() === '보호자 등록 1건');
    await pa.selectOption('[data-zl-filter="region"]', '서울특별시');
    await pa.waitForFunction(() => document.querySelector('.zl3-count')?.textContent.trim() === '보호자 등록 0건');
    await pa.selectOption('[data-zl-filter="region"]', '');
    await pa.waitForFunction(() => document.querySelector('.zl3-count')?.textContent.trim() === '보호자 등록 1건');
  });

  const pb = await (await ctx(B)).newPage(); pb.on('pageerror', e => errors.push(String(e)));
  await step('B: 공유 링크로 상세 열기 → 목격 제보 (하단 버튼이 하단 탭과 겹치지 않음)', async () => {
    await pb.goto(BASE + '/owner?lost=' + postId, {waitUntil: 'load'});
    await pb.waitForSelector('.zl3-detail-view [data-zl="report"]');
    const pos = await pb.evaluate(() => ({act: document.querySelector('.zl3-actions').getBoundingClientRect(), bar: document.querySelector('.mobilebar').getBoundingClientRect()}));
    assert.ok(pos.act.bottom <= pos.bar.top + 1, `버튼 ${pos.act.bottom} / 탭 ${pos.bar.top}`);
    assert.ok(pos.act.height >= 44);
    await pb.screenshot({path: path.join(SHOTS, 'lost-07-detail-visitor.png')});
    await pb.locator('[data-zl="report"]').click();
    await pb.waitForSelector('#zl3-report');
    await pb.fill('#zl3-r-time', '19:30');
    await pb.fill('#zl3-r-place', '복대동 편의점 앞');
    await pb.fill('#zl3-r-note', '회색 고양이가 차 밑에 숨어 있었어요');
    await pb.fill('#zl3-r-contact', '010-1111-2222');
    await pb.screenshot({path: path.join(SHOTS, 'lost-08-report-form.png'), fullPage: true});
    await pb.locator('#zl3-report .zl3-submit').click();
    await pb.waitForFunction(() => zl.view === 'detail' && document.querySelectorAll('.zl3-sightings li').length === 1);
    const t = await pb.locator('.zl3-sightings').innerText();
    assert.ok(t.includes('복대동 편의점 앞') && t.includes('차 밑에') && !t.includes('010-1111-2222'), '제보자 화면에 연락처 노출 안 됨: ' + t);
    await pb.goBack(); await pb.waitForFunction(() => zl.view !== 'report');
  });
  await step('A: 제보 연락처 확인(작성자만) → 찾기 완료 → 목록에서 제외', async () => {
    await pa.locator('.zl3-item').first().click();
    await pa.waitForFunction(() => document.querySelectorAll('.zl3-sightings li').length === 1);
    assert.ok((await pa.locator('.zl3-sightings').innerText()).includes('연락처 010-1111-2222'));
    assert.equal(await pa.locator('.zl3-sightings a[href="tel:01011112222"]').count(), 1);
    await pa.screenshot({path: path.join(SHOTS, 'lost-09-author-sighting.png'), fullPage: true});
    pa.once('dialog', d => d.accept());
    await pa.locator('[data-zl="resolve"]').click();
    await pa.waitForSelector('.zl3-reunited');
    assert.ok((await pa.locator('.zl3-head .zl3-state').innerText()).includes('가족에게 돌아갔어요'));
    await pa.screenshot({path: path.join(SHOTS, 'lost-10-reunited.png'), fullPage: true});
    await pa.locator('.zl3-detail-view [data-zl="back"]').click();
    await pa.waitForFunction(() => document.querySelector('.zl3-count')?.textContent.trim() === '보호자 등록 0건');
    assert.equal((await pa.locator('.zl3-list-view > .zl3-empty').innerText()).trim(), '아직 등록된 아이가 없어요.');
  });
  await step('뒤로 가기: 목록 → 더 보기, 하단 탭은 더 보기 유지', async () => {
    assert.equal(await pa.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'), 'more');
    await pa.locator('.zl3-list-view [data-action="lost-pet-back"]').click();
    await pa.waitForFunction(() => state.page === 'more');
  });
  await step('페이지 오류 없음', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  const failed = results.filter(r => !r[0]);
  console.log(`\n${results.length - failed.length}/${results.length} 통과 · 캡처: ${SHOTS}`);
  if (failed.length) process.exitCode = 1;
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => { if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} } fs.rmSync(PERSIST, {recursive: true, force: true}); });
