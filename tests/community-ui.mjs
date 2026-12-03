// ZENO 보호자 커뮤니티 화면 테스트 (2026-12-02, 실제 브라우저 + 로컬 서버)
// - worker.js를 wrangler dev --local로 띄워 로컬 D1·Durable Object·R2만 사용합니다. 운영 서버에 접속하지 않습니다.
// - 두 보호자(A: 390px 휴대폰, B: 360px 휴대폰)가 화면에서 실제로 메시지를 주고받는지 확인합니다.
// - 모바일 키보드가 올라온 상태(보이는 높이 축소)에서도 입력창·마지막 메시지가 가려지지 않는지 확인합니다.
// 실행: CHROME_PATH=/usr/bin/google-chrome node tests/community-ui.mjs
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

let chromium;
try { ({chromium} = await import('playwright')); }
catch { ({chromium} = createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM || import.meta.url)('playwright')); }

const PORT = Number(process.env.ZENO_TEST_PORT || 8796);
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-community-ui-'));
const WRANGLER = path.join(ROOT, 'node_modules', '.bin', 'wrangler');
const SHOTS = process.env.SCREENSHOT_DIR || 'screenshots';
fs.mkdirSync(SHOTS, {recursive: true});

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
function run(cmd, args) {
  const r = spawnSync(cmd, args, {cwd: ROOT, encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} 실패\n${r.stdout}\n${r.stderr}`);
}
async function startServer() {
  run(WRANGLER, ['d1', 'execute', 'zeno-live-db', '--config', testConfig(), '--local', '--persist-to', PERSIST, '--file=schema.sql']);
  const vars = [['SESSION_SECRET', 'zeno-test-only-secret'], ['HOSPITAL_SOO_PIN', 'a'], ['HOSPITAL_NAEUM_PIN', 'b'], ['HOSPITAL_TPLUS_PIN', 'c']].flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  server = spawn(WRANGLER, ['dev', '--config', path.join(PERSIST, 'wrangler.test.toml'), '--local', '--persist-to', PERSIST, '--ip', '127.0.0.1', '--port', String(PORT), ...vars], {cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let log = ''; server.stdout.on('data', d => { log += d; }); server.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    try { const r = await fetch(BASE + '/api/ping'); if (r.ok) return; } catch {}
  }
  throw new Error('로컬 서버 시작 실패\n' + log.slice(-2000));
}
async function register(name) {
  const r = await fetch(BASE + '/api/auth/register', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({username: name, password: 'pw-' + name + '-123', displayName: name})});
  assert.equal(r.status, 201, '가입 실패');
  return (await r.json()).token;
}
const report = [];

let browser;
async function main() {
  await startServer();
  browser = await chromium.launch({headless: true, ...(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {})});
  const open = async (width, token) => {
    const ctx = await browser.newContext({viewport: {width, height: 760}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul', serviceWorkers: 'block'});
    await ctx.route(/^https:\/\//, r => r.fulfill({status: 404, body: ''}));
    if (token) await ctx.addInitScript(t => localStorage.setItem('zeno-owner-auth', t), token);
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(BASE + '/owner', {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => typeof state === 'object' && typeof zenoCommunityPage === 'function');
    return {ctx, page, errors};
  };

  // 1) 비로그인 목록
  const guest = await open(390);
  await guest.page.locator('.mobilebar button[data-nav="community"]').click();
  await guest.page.waitForSelector('.zc-row');
  const g = await guest.page.evaluate(() => {
    const rows = [...document.querySelectorAll('.zc-row')];
    const vh = innerHeight, bar = document.querySelector('.mobilebar').getBoundingClientRect().top;
    const sec = document.querySelector('.zc-page');
    const all = [sec, ...sec.querySelectorAll('*')];
    const grad = all.filter(el => getComputedStyle(el).backgroundImage.includes('gradient')).length;
    const dark = all.filter(el => { const c = getComputedStyle(el).backgroundColor.match(/\d+/g); return c && c.length >= 3 && Number(c[3] ?? 1) > 0.5 && (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 90; }).length;
    return {
      names: rows.map(r => r.querySelector('.zc-row-name').textContent),
      fully: rows.filter(r => { const b = r.getBoundingClientRect(); return b.top >= 0 && b.bottom <= Math.min(vh, bar); }).length,
      rowH: Math.round(rows[0].getBoundingClientRect().height),
      rowHs: rows.map(r => Math.round(r.getBoundingClientRect().height)),
      h1: parseFloat(getComputedStyle(document.querySelector('.zc-head h1')).fontSize),
      h1Text: document.querySelector('.zc-head h1').textContent,
      sub: document.querySelector('.zc-sub')?.textContent,
      intro: rows.every(r => /참여 0명/.test(r.querySelector('.zc-row-meta').textContent)) && !document.querySelector('.zc-row-intro'),
      empty: rows.every(r => r.querySelector('.zc-row-last').textContent === '첫 대화를 시작해 보세요.'),
      ava: rows.map(r => { const a = r.querySelector('.zc-ava'), b = a.getBoundingClientRect(), cs = getComputedStyle(a); return {w: Math.round(b.width), h: Math.round(b.height), round: cs.borderRadius === '50%', shadow: cs.boxShadow, border: cs.borderTopWidth, photo: a.tagName === 'IMG' && a.src.startsWith('data:image/webp') && a.naturalWidth === a.naturalHeight}; }),
      font: (() => { const q = (sel) => getComputedStyle(rows[0].querySelector(sel)); return {name: q('.zc-row-name').fontSize + '/' + q('.zc-row-name').fontWeight, last: q('.zc-row-last').fontSize, meta: q('.zc-row-meta').fontSize, time: q('.zc-row-time').fontSize}; })(),
      pad: (() => { const r = rows[0].getBoundingClientRect(), a = rows[0].querySelector('.zc-ava').getBoundingClientRect(), t = rows[0].querySelector('.zc-row-main').getBoundingClientRect(); return {left: Math.round(a.left - r.left), right: Math.round(r.right - t.right), gap: Math.round(t.left - a.right)}; })(),
      guide: document.querySelector('.zc-guide')?.textContent, longNote: !!document.querySelector('.zc-page .zc-note'),
      infoText: document.body.innerText.includes('병원 사정에 따라 정보가 변경될 수 있어요.'),
      overlap: rows.some(r => { const n = r.querySelector('.zc-row-name').getBoundingClientRect(), t = r.querySelector('.zc-row-time').getBoundingClientRect(); return n.right > t.left + 0.5; }),
      overflow: document.documentElement.scrollWidth > innerWidth,
      badges: document.querySelectorAll('.zc-badge').length,
      login: !!document.querySelector('.zc-login'), grad, dark,
      emoji: /\p{Extended_Pictographic}/u.test(sec.innerText),
      tab: document.querySelector('.mobilebar button[data-nav="community"]').innerText.trim(),
    };
  });
  assert.deepEqual(g.names, ['고양이 보호자방', '강아지 보호자방', '특수동물 보호자방', '동물병원 정보 공유방'], '대화방 4개·순서');
  // 2026-12-03: 로그인하지 않은 기기도 체험 계정이 자동 연결되므로 '로그인하면…' 안내가 보이지 않아야 함
  assert.ok(g.intro && g.empty && g.badges === 0 && !g.login, '로그인 없이 목록 실제 데이터 표시(로그인 안내 없음)');
  assert.ok(g.grad === 0 && g.dark === 0 && !g.emoji, '그라데이션·네이비·이모지 없음');
  assert.ok(g.h1 <= 20 && g.h1Text === '커뮤니티' && g.sub === '보호자들과 일상과 경험을 나눠보세요.', '상단 ' + JSON.stringify([g.h1, g.h1Text, g.sub]));
  assert.ok(g.rowHs.every(h => h >= 80 && h <= 88), '대화방 높이 80~88px ' + g.rowHs);
  assert.ok(g.ava.every(a => a.w >= 50 && a.w <= 52 && a.w === a.h && a.round && a.shadow === 'none' && a.border === '0px'), '원형 프로필 ' + JSON.stringify(g.ava));
  assert.ok(g.ava.filter(a => a.photo).length >= 2, '프로젝트 내부 사진 사용 ' + JSON.stringify(g.ava));
  assert.deepEqual(g.font, {name: '16px/600', last: '14px', meta: '12px', time: '12px'}, '글자 크기');
  assert.deepEqual(g.pad, {left: 16, right: 16, gap: 12}, '여백');
  assert.ok(g.guide === '커뮤니티 이용 안내' && !g.longNote && !g.infoText, '하단 정리');
  assert.ok(!g.overlap && !g.overflow, '겹침·가로 넘침 없음');
  assert.equal(g.fully, 4, '한 화면 대화방 수 ' + g.fully);
  assert.equal(g.tab, '커뮤니티');
  await guest.page.screenshot({path: path.join(SHOTS, 'community-list-guest-390.png')});
  await guest.page.locator('.zc-guide').click();
  assert.ok(/개인정보/.test(await guest.page.locator('.zc-sheet').innerText()), '이용 안내 시트');
  await guest.page.screenshot({path: path.join(SHOTS, 'community-guide-390.png')});
  await guest.page.locator('[data-cm="sheet-close"]').click();
  await guest.page.locator('.zc-row[data-id="cat"]').click();
  await guest.page.waitForTimeout(1500);
  assert.notEqual(await guest.page.evaluate(() => state.page), 'login', '체험 계정인데 로그인 화면으로 이동');
  await guest.page.screenshot({path: path.join(SHOTS, 'community-guest-open-390.png')});
  report.push(`로그인 없이(체험 계정) 390px: 대화방 ${g.names.length}개, 한 화면에 ${g.fully}개 완전히 보임(행 높이 ${g.rowH}px), 대화방 누르면 로그인 화면 없이 열림`);
  await guest.ctx.close();

  // 1-1) 갤럭시 S25+ (384×832): 겹침·가로 넘침 없이 4개 방이 한 화면에
  {
    const s25 = await open(384);
    await s25.page.setViewportSize({width: 384, height: 832});
    await s25.page.locator('.mobilebar button[data-nav="community"]').click();
    await s25.page.waitForSelector('.zc-row');
    const r = await s25.page.evaluate(() => {
      const bar = document.querySelector('.mobilebar').getBoundingClientRect().top, rows = [...document.querySelectorAll('.zc-row')];
      const clip = el => el.scrollWidth > el.clientWidth + 1;
      return {fully: rows.filter(x => { const b = x.getBoundingClientRect(); return b.top >= 0 && b.bottom <= bar; }).length, overflow: document.documentElement.scrollWidth > innerWidth,
        overlap: rows.some(x => x.querySelector('.zc-row-name').getBoundingClientRect().right > x.querySelector('.zc-row-time').getBoundingClientRect().left + 0.5),
        clipped: rows.filter(x => clip(x.querySelector('.zc-row-name'))).length, headTop: Math.round(document.querySelector('.zc-head').getBoundingClientRect().top)};
    });
    assert.ok(r.fully === 4 && !r.overflow && !r.overlap && r.clipped === 0, '갤럭시 S25+ ' + JSON.stringify(r));
    await s25.page.screenshot({path: path.join(SHOTS, 'community-list-s25plus-384.png')});
    report.push(`갤럭시 S25+ 384×832: 4개 방 한 화면, 제목 위 여백 ${r.headTop}px, 겹침·가로 넘침 없음`);
    await s25.ctx.close();
  }

  // 2) A·B 로그인, 닉네임 정하고 참여
  const A = await open(390, await register('ui_owner_a'));
  const B = await open(360, await register('ui_owner_b'));
  for (const [u, nick] of [[A, '나비맘'], [B, '초코아빠']]) {
    await u.page.evaluate(() => navTo('community'));
    await u.page.locator('.zc-row[data-id="cat"]').click();
    await u.page.waitForSelector('#zc-room .zc-join');
    assert.equal(await u.page.locator('.mobilebar').isVisible(), false, '대화방에서 하단 탭 숨김');
    await u.page.locator('.zc-join').click();
    await u.page.fill('#zc-nick', nick);
    await u.page.locator('#zc-profile [type=submit]').click();
    await u.page.waitForSelector('#zc-input');
  }
  assert.ok(/고양이 일상/.test(await A.page.locator('#zc-room .zc-intro').innerText()), '대화방 소개는 대화방 안에 표시');
  await A.page.screenshot({path: path.join(SHOTS, 'community-room-joined-390.png')});

  // 3) A → B 실시간 전송 (B는 아무것도 누르지 않음)
  await A.page.fill('#zc-input', '우리 고양이가 요즘 물을 많이 마셔요\n<b>굵게</b> <img src=x onerror="window.__x=1">');
  await A.page.locator('.zc-send').click();
  const t0 = Date.now();
  await B.page.waitForFunction(() => [...document.querySelectorAll('#zc-room .zc-text')].some(x => x.textContent.includes('물을 많이')), null, {timeout: 10000});
  const latency = Date.now() - t0;
  const xss = await B.page.evaluate(() => ({fired: !!window.__x, tags: document.querySelectorAll('#zc-room .zc-text b, #zc-room .zc-text img').length, text: document.querySelector('#zc-room .zc-text').textContent}));
  assert.ok(!xss.fired && xss.tags === 0 && xss.text.includes('<b>굵게</b>'), 'XSS 문자열이 글자로만 표시');
  const ws = await B.page.evaluate(() => !!zc.ws && zc.ws.readyState === 1);
  report.push(`A→B 전송: B 화면 표시까지 ${latency}ms (WebSocket 연결 ${ws ? '사용' : '미사용, 주기 확인'}), HTML 태그는 글자로만 표시`);

  // 4) B가 답장 → A 화면에 답장 인용 표시
  await B.page.locator('#zc-room .zc-msg:not(.is-me) .zc-bubble').first().click();
  await B.page.locator('[data-cm="m-reply"]').click();
  await B.page.fill('#zc-input', '병원에서 신장 수치 검사 받아보셨어요?');
  await B.page.locator('.zc-send').click();
  await A.page.waitForFunction(() => [...document.querySelectorAll('#zc-room .zc-quote')].some(x => x.textContent.includes('물을 많이')), null, {timeout: 10000});
  report.push('B→A 답장: A 화면에 원문 인용과 함께 표시');

  // 5) 시간·날짜 표시
  const meta = await A.page.evaluate(() => ({day: document.querySelector('#zc-room .zc-day span')?.textContent, time: document.querySelector('#zc-room .zc-time')?.textContent}));
  assert.match(meta.day, /\d{4}년 \d{1,2}월 \d{1,2}일 .요일/);
  assert.match(meta.time, /(오전|오후) \d{1,2}:\d{2}/);

  // 6) 키보드가 올라온 상황: 보이는 높이를 760→420으로 줄여도 입력창·마지막 메시지가 보임
  await A.page.locator('#zc-input').focus();
  await A.page.setViewportSize({width: 390, height: 420});
  await A.page.waitForTimeout(400);
  const kb = await A.page.evaluate(() => {
    const vh = window.visualViewport ? visualViewport.height : innerHeight;
    const input = document.getElementById('zc-input').getBoundingClientRect();
    const msgs = document.querySelectorAll('#zc-room .zc-msg');
    const last = msgs[msgs.length - 1].getBoundingClientRect();
    const scroll = document.getElementById('zc-scroll').getBoundingClientRect();
    return {vh, inputBottom: input.bottom, lastBottom: last.bottom, scrollBottom: scroll.bottom};
  });
  assert.ok(kb.inputBottom <= kb.vh + 1, '키보드 상태 입력창 가려짐 ' + JSON.stringify(kb));
  assert.ok(kb.lastBottom <= kb.scrollBottom + 1, '키보드 상태 마지막 메시지 가려짐 ' + JSON.stringify(kb));
  await A.page.screenshot({path: path.join(SHOTS, 'community-room-keyboard-390.png')});
  await A.page.setViewportSize({width: 390, height: 760});
  report.push(`키보드 상태(보이는 높이 ${kb.vh}px): 입력창 아래 끝 ${Math.round(kb.inputBottom)}px, 마지막 메시지 보임`);

  // 7) 본인 메시지 삭제 → B 화면에서 '삭제된 메시지'
  await A.page.locator('#zc-room .zc-msg.is-me .zc-bubble').first().click();
  A.page.once('dialog', d => d.accept());
  await A.page.locator('[data-cm="m-delete"]').click();
  await B.page.waitForFunction(() => [...document.querySelectorAll('#zc-room .zc-bubble.is-gone')].some(x => x.textContent.includes('삭제된 메시지')), null, {timeout: 10000});
  report.push('A 삭제 → B 화면에 "삭제된 메시지입니다." 반영');

  // 8) 사진 첨부 (A) → B 화면에 사진 표시
  await A.page.setInputFiles('#zc-file', {name: 'cat.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAV0lEQVR4Xu3RAQkAIQAEQTX1ZzKJseRTLMJMgjt2nv2Nl62Xx/8cqClQU6CmQE2BmgI1BWoK1BSoKVBToKZATYGaAjUFagrUFKgpUFOgpkBNgZoCNQVqFzIAAkqqO4p/AAAAAElFTkSuQmCC', 'base64')});
  await A.page.waitForFunction(() => zc.attach && zc.attach.id, null, {timeout: 10000});
  await A.page.locator('.zc-send').click();
  await B.page.waitForFunction(() => [...document.querySelectorAll('#zc-room img[data-zc-img]')].some(i => i.complete && i.naturalWidth > 0), null, {timeout: 10000});
  report.push('사진: A가 PNG 선택 → JPEG로 줄여 올림 → B 화면에 표시');
  await B.page.locator('#zc-room .zc-msg:not(.is-me) button.zc-bubble:has(img)').last().click();
  await B.page.locator('[data-cm="m-view"]').click();
  await B.page.waitForSelector('.zc-viewer img');
  await B.page.screenshot({path: path.join(SHOTS, 'community-photo-viewer-360.png')});
  await B.page.locator('.zc-viewer').click();
  await B.page.waitForFunction(() => !document.querySelector('.zc-viewer'));

  // 9) 차단 → A의 메시지가 B 화면에서 사라짐
  await B.page.locator('#zc-room .zc-msg:not(.is-me) button.zc-bubble').last().click();
  B.page.once('dialog', d => d.accept());
  await B.page.locator('[data-cm="m-block"]').click();
  await B.page.waitForFunction(() => !document.querySelector('#zc-room .zc-msg:not(.is-me)'));
  report.push('차단: B 화면에서 A의 메시지 숨김');

  // 10) 신고 화면 (A가 B 메시지 신고)
  await A.page.locator('#zc-room .zc-msg:not(.is-me) .zc-bubble').first().click();
  await A.page.locator('[data-cm="m-report"]').click();
  await A.page.locator('input[name=reason][value=spam]').check();
  await A.page.locator('#zc-report [type=submit]').click();
  await A.page.waitForFunction(() => !document.querySelector('.zc-sheet-bg'));
  report.push('신고: 사유 선택 후 접수');

  // 11) 목록으로 돌아가기(뒤로가기), 읽지 않은 수 표시
  await A.page.goBack();
  await A.page.waitForFunction(() => !document.getElementById('zc-room'));
  assert.equal(await A.page.locator('.mobilebar').isVisible(), true, '목록에서 하단 탭 복귀');
  await B.page.fill('#zc-input', 'A가 목록에 있을 때 보낸 메시지');
  await B.page.locator('.zc-send').click();
  await A.page.evaluate(() => zcLoadRooms(true));
  await A.page.waitForFunction(() => document.querySelector('.zc-row[data-id="cat"] .zc-badge')?.textContent === '1', null, {timeout: 10000});
  await A.page.screenshot({path: path.join(SHOTS, 'community-list-unread-390.png')});
  report.push('뒤로가기로 목록 복귀, 읽지 않은 메시지 1 표시');

  // 12) 대화방 나가기 → 참여 인원 감소
  await B.page.locator('[data-cm="menu"]').click();
  B.page.once('dialog', d => d.accept());
  await B.page.locator('[data-cm="r-leave"]').click();
  await B.page.waitForFunction(() => !document.getElementById('zc-room'));
  await B.page.waitForFunction(() => /참여 1명/.test(document.querySelector('.zc-row[data-id="cat"] .zc-row-meta')?.textContent || ''), null, {timeout: 10000});
  report.push('B 나가기 → 고양이 보호자방 참여 1명');

  // 13) 새로고침 후 참여 상태 유지, 360px 화면에서도 4개 방이 한 화면에 보임
  await A.page.reload({waitUntil: 'domcontentloaded'});
  await A.page.waitForFunction(() => typeof navTo === 'function');
  await A.page.evaluate(() => navTo('community'));
  await A.page.waitForSelector('.zc-row[data-id="cat"]');
  assert.ok(/참여 중/.test(await A.page.locator('.zc-row[data-id="cat"] .zc-row-meta').innerText()), '새로고침 후 참여 중 표시 유지');
  assert.equal(await A.page.evaluate(() => { const x = document.querySelector('.zc-row[data-id="cat"] .zc-joined'); return x && getComputedStyle(x).backgroundColor; }), 'rgba(0, 0, 0, 0)', '참여 중은 배경 없는 텍스트');
  const fit360 = await B.page.evaluate(() => {
    const bar = document.querySelector('.mobilebar').getBoundingClientRect().top;
    const rows = [...document.querySelectorAll('.zc-row')];
    return {n: rows.length, fully: rows.filter(r => { const b = r.getBoundingClientRect(); return b.top >= 0 && b.bottom <= Math.min(innerHeight, bar); }).length, overflow: document.documentElement.scrollWidth > innerWidth};
  });
  assert.ok(fit360.n === 4 && fit360.fully === 4 && !fit360.overflow, '360px 한 화면 4개·가로 넘침 없음 ' + JSON.stringify(fit360));
  await B.page.screenshot({path: path.join(SHOTS, 'community-list-360.png')});
  report.push('새로고침 후 참여 중 유지, 360px 화면에서도 대화방 4개 모두 보임·가로 넘침 없음');

  // 14) 동물병원 정보 공유방 안내 문구
  await A.page.locator('.zc-row[data-id="vet-review"]').click();
  await A.page.waitForSelector('#zc-room .zc-notice');
  assert.equal(await A.page.locator('#zc-room .zc-notice').innerText(), '보호자 개인의 경험을 공유하는 공간입니다. 정확한 진단과 치료는 수의사에게 상담해 주세요. 특정 병원·의료진에 대한 비방이나 확인되지 않은 사실은 올리지 말아 주세요.');
  const otherNotice = await A.page.evaluate(() => zc.rooms.filter(r => r.id !== 'vet-review' && r.notice).length);
  assert.equal(otherNotice, 0, '다른 방에는 안내 문구 없음');
  await A.page.screenshot({path: path.join(SHOTS, 'community-vet-room-390.png')});
  report.push('동물병원 정보 공유방 안에 안내 문구 표시');

  for (const u of [A, B]) assert.deepEqual(u.errors, [], '페이지 오류');
  await browser.close();
  console.log('보호자 커뮤니티 화면 테스트 통과\n- ' + report.join('\n- '));
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(async () => {
  try { await browser?.close(); } catch {}
  if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} }
  fs.rmSync(PERSIST, {recursive: true, force: true});
});
