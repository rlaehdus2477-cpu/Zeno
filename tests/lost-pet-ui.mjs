// '더 보기' → '잃어버린 아이 찾기' 카드·안내 화면 검증 (전체 owner.html을 실제 브라우저로 렌더링)
// 실행: node tests/lost-pet-ui.mjs  (playwright 필요, PLAYWRIGHT_REQUIRE_FROM으로 위치 지정 가능)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
let chromium;
try{({chromium}=await import('playwright'));}
catch{({chromium}=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM||import.meta.url)('playwright'));}
const html=fs.readFileSync(process.env.ZENO_OWNER_HTML||fileURLToPath(new URL('../owner.html',import.meta.url)),'utf8');
const shots=process.env.SCREENSHOT_DIR||'screenshots';
fs.mkdirSync(shots,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
for(const [w,h] of [[360,780],[384,832],[390,844]]){
 const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 const external=[];
 await context.route(/^https:\/\//,route=>{
  if(route.request().resourceType()==='document')external.push(route.request().url());
  return route.fulfill({status:200,contentType:'text/html',body:'<title>external</title>'});
 });
 await context.route('http://zeno.test/**',route=>new URL(route.request().url()).pathname==='/owner'
  ?route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html})
  :route.fulfill({status:503,contentType:'application/json',body:'{}'}));
 const page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof navTo==='function');
 await page.evaluate(()=>navTo('more'));
 // 순서(2026-12-03 v3): 제목 → ZENO PASS → 내 예약 → 잃어버린 아이 찾기·에티켓 → 보호소 지원 → 하단 안내
 const order=await page.evaluate(()=>[...document.querySelector('.zeno-more-v3').children].map(c=>c.className).join('|'));
 assert.equal(order,'zm-head|zm-pass|zm-group|zm-group|zm-giving|zm-foot','배치: '+order);
 const card=page.locator('[data-action="lost-pet-open"]');
 assert.equal(await card.innerText().then(t=>t.replace(/\s+/g,' ').trim()),'잃어버린 아이 찾기 청주에서 보호 중인 동물을 확인하고 보호센터에 문의할 수 있어요.');
 assert.equal(await card.locator('svg.zm-chevron').count(),1,'화살표');
 await page.screenshot({path:`${shots}/lost-more-${w}.png`,fullPage:true});
 // 기존 항목 그대로
 for(const t of ['ZENO PASS','내 예약','로그인','보호소 건강검진 지원','서비스 안내'])assert.ok((await page.locator('.zeno-more-page').innerText()).includes(t),'기존 항목 '+t);
 await card.click();
 assert.equal(await page.evaluate(()=>state.page),'lost-pet');
 assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more','하단 탭은 더 보기 유지');
 // 보호 동물 불러오기가 끝나 화면이 다시 그려진 뒤에 측정 (느린 CI에서 교체 직전 요소를 재는 경쟁 방지)
 await page.waitForFunction(()=>!['idle','loading'].includes(zenoLostPets.status));
 // 2026-12-03 v2: 헤더(뒤로가기+제목 한 줄, ZENO 로고 없음) → 보호 중인 동물 → 실종·분실 도움 목록 → 안내 → 출처
 assert.equal(await page.locator('.zeno-lost-v2 .zl-head h1').innerText(),'잃어버린 아이 찾기');
 assert.equal(await page.locator('.zeno-lost-v2 .mobile-logo,.zeno-lost-v2 .zeno-owner-top').count(),0,'ZENO 로고 제거');
 const head=await page.evaluate(()=>{const el=document.querySelector('.zeno-lost-v2 .zl-head');return {h:el.getBoundingClientRect().height,fs:getComputedStyle(el.querySelector('h1')).fontSize,fw:getComputedStyle(el.querySelector('h1')).fontWeight,back:el.querySelector('.zl-back').getBoundingClientRect().width}});
 assert.ok(head.h>=52&&head.h<=56,'헤더 높이 '+head.h);assert.equal(head.fs,'19px');assert.equal(head.fw,'600');assert.ok(head.back>=44,'뒤로가기 터치 영역');
 const links=await page.$$eval('.zeno-lost-page a',as=>as.map(a=>[a.textContent.replace(/\s+/g,' ').trim(),a.getAttribute('href'),a.target,a.className]));
 assert.deepEqual(links.map(l=>l.slice(0,3)),[
  ['보호 중인 동물 전체 보기','https://www.animal.go.kr/front/awtis/public/publicList.do','_blank'],
  ['동물보호센터 문의청주시 · 043-201-2298','tel:0432012298',''],
  ['반려동물 분실 신고국가동물보호정보시스템','https://www.animal.go.kr','_blank']]);
 const all=await page.evaluate(()=>{const el=document.querySelector('.zl-all'),c=getComputedStyle(el);return {h:el.getBoundingClientRect().height,bg:c.backgroundColor,img:c.backgroundImage,color:c.color}});
 assert.equal(all.h,44,'전체 보기 높이');assert.equal(all.img,'none','그라데이션 없음');assert.equal(all.bg,'rgb(237, 245, 255)');assert.equal(all.color,'rgb(27, 100, 218)');
 for(const r of await page.evaluate(()=>[...document.querySelectorAll('.zl-row')].map(r=>r.getBoundingClientRect().height)))assert.ok(r>=60&&r<=68,'행 높이 '+r);
 const text=await page.locator('.zeno-lost-page').innerText();
 for(const t of ['보호 중인 동물','청주시','실종·분실 도움','방문 전에 전화로 먼저 확인','10일 이내에 변경신고','정보 제공: 국가동물보호정보시스템','공공기관 정보 기준 · 확인일 2026.12.02'])assert.ok(text.includes(t),t);
 for(const t of ['1. 보호 중인 동물 확인','2. 청주시','3. 분실 신고'])assert.ok(!text.includes(t),'번호 제거: '+t);
 // 첫 화면(하단 탭 위)에서 전체 보기·보호센터 문의·분실 신고까지 보임
 const fold=await page.evaluate(()=>{const bar=document.querySelector('.mobilebar').getBoundingClientRect().top;return [...document.querySelectorAll('.zl-all,.zl-row')].every(el=>el.getBoundingClientRect().bottom<=bar)});
 assert.ok(fold,'첫 화면에 주요 행동 모두 보임');
 // 가로 넘침 없음
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'가로 넘침');
 await page.screenshot({path:`${shots}/lost-guide-${w}.png`,fullPage:true});
 // 외부 링크는 새 창, 앱 화면 유지
 for(const sel of ['.zl-all','.zl-row[target="_blank"]']){
  const [popup]=await Promise.all([context.waitForEvent('page'),page.click(sel)]);
  await popup.close();
  assert.equal(await page.evaluate(()=>state.page),'lost-pet','앱 화면 유지: '+sel);
 }
 // 앱 내 뒤로 → 더 보기, 브라우저 뒤로도 확인
 await page.click('[data-action="lost-pet-back"]');
 await page.waitForFunction(()=>state.page==='more');
 await card.click();await page.goBack();await page.waitForFunction(()=>state.page==='more');
 // 기존 더 보기 이동 정상
 await page.click('.zm-pass[data-nav="pass"]');assert.equal(await page.evaluate(()=>state.page),'pass');
 await page.evaluate(()=>navTo('more'));
 await page.click('.zm-row[data-nav="bookings"]');assert.equal(await page.evaluate(()=>state.page),'bookings');
 await page.evaluate(()=>navTo('more'));
 await page.click('.zm-link[data-value="service"]');assert.equal(await page.evaluate(()=>state.modal?.type),'more-service');
 assert.deepEqual(errors,[],'페이지 오류');
 console.log('ok',w,'external docs:',external.length);
 await context.close();
}
await browser.close();
