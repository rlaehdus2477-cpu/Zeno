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
for(const [w,h] of [[360,780],[390,844]]){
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
 // 순서: ZENO 소개 → 잃어버린 아이 찾기 → 서비스 안내
 const order=await page.evaluate(()=>{const p=document.querySelector('.zeno-more-page');return [...p.children].map(c=>['zeno-lost-entry','zeno-more-about','zeno-more-account','zeno-more-list','zeno-service-guide'].find(x=>c.classList.contains(x))||c.className).join('|')});
 assert.match(order,/zeno-more-list\|.*zeno-more-account\|.*zeno-more-about\|zeno-lost-entry\|zeno-service-guide/,'카드 위치: '+order);
 const card=page.locator('[data-action="lost-pet-open"]');
 assert.equal(await card.innerText().then(t=>t.replace(/\s+/g,' ').trim()),'잃어버린 아이 찾기 청주에서 보호 중인 동물을 확인하고 보호센터에 문의할 수 있어요.');
 assert.equal(await card.locator('svg.zeno-more-chevron').count(),1,'화살표');
 // 같은 카드 스타일
 const style=await page.evaluate(()=>{const g=s=>{const c=getComputedStyle(document.querySelector(s));return [c.backgroundColor,c.borderTopWidth,c.borderTopColor,c.borderRadius,c.paddingTop,c.paddingLeft].join()};return [g('.zeno-more-about:not(.zeno-lost-entry) .zeno-giving-card'),g('.zeno-lost-entry-card')]});
 assert.equal(style[1],style[0],'ZENO 소개 카드와 같은 스타일');
 await page.screenshot({path:`${shots}/lost-more-${w}.png`,fullPage:true});
 // 기존 항목 그대로
 for(const t of ['ZENO PASS','내 예약','로그인','ZENO 소개','서비스 안내'])assert.ok((await page.locator('.zeno-more-page').innerText()).includes(t),'기존 항목 '+t);
 await card.click();
 assert.equal(await page.evaluate(()=>state.page),'lost-pet');
 assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more','하단 탭은 더 보기 유지');
 const links=await page.$$eval('.zeno-lost-page a',as=>as.map(a=>[a.textContent,a.getAttribute('href'),a.target,a.className]));
 assert.deepEqual(links.map(l=>l.slice(0,3)),[
  ['보호 중인 동물 보기','https://www.animal.go.kr/front/awtis/public/publicList.do','_blank'],
  ['전화하기 043-201-2298','tel:0432012298',''],
  ['분실 신고하기','https://www.animal.go.kr','_blank']]);
 assert.ok(!links[0][3].includes('is-secondary')&&links[1][3].includes('is-secondary')&&links[2][3].includes('is-secondary'),'첫 버튼만 주요 버튼');
 const text=await page.locator('.zeno-lost-page').innerText();
 for(const t of ['1. 보호 중인 동물 확인','2. 청주시 반려동물보호센터 문의','3. 분실 신고','공공기관 정보 기준 · 확인일 2026.12.02'])assert.ok(text.includes(t),t);
 // 가로 넘침 없음
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'가로 넘침');
 await page.screenshot({path:`${shots}/lost-guide-${w}.png`,fullPage:true});
 // 외부 링크는 새 창, 앱 화면 유지
 for(const name of ['보호 중인 동물 보기','분실 신고하기']){
  const [popup]=await Promise.all([context.waitForEvent('page'),page.getByText(name,{exact:true}).click()]);
  await popup.close();
  assert.equal(await page.evaluate(()=>state.page),'lost-pet','앱 화면 유지: '+name);
 }
 // 앱 내 뒤로 → 더 보기, 브라우저 뒤로도 확인
 await page.click('[data-action="lost-pet-back"]');
 await page.waitForFunction(()=>state.page==='more');
 await card.click();await page.goBack();await page.waitForFunction(()=>state.page==='more');
 // 기존 더 보기 이동 정상
 await page.click('.zeno-more-item[data-nav="pass"]');assert.equal(await page.evaluate(()=>state.page),'pass');
 await page.evaluate(()=>navTo('more'));
 await page.click('.zeno-more-item[data-nav="bookings"]');assert.equal(await page.evaluate(()=>state.page),'bookings');
 await page.evaluate(()=>navTo('more'));
 await page.click('.zeno-service-guide summary');assert.equal(await page.evaluate(()=>document.querySelector('.zeno-service-guide').open),true);
 assert.deepEqual(errors,[],'페이지 오류');
 console.log('ok',w,'external docs:',external.length);
 await context.close();
}
await browser.close();
