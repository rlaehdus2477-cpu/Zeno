// '더 보기' → '잃어버린 아이 찾기' 진입·화면 구조 검증 (전체 owner.html을 실제 브라우저로 렌더링, 서버 응답은 가짜 빈 목록)
// 2026-12-03 v3: 보호자 게시판(찾고 있는 아이 / 보호 중인 아이) + 하단 '도움이 필요하신가요?'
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
 await context.route(/^https:\/\//,route=>route.fulfill({status:200,contentType:'text/html',body:'<title>external</title>'}));
 const asked=[];
 await context.route('http://zeno.test/**',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/owner')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
  if(u.pathname==='/api/lost/posts'){asked.push(u.search);return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,total:0,items:[],nextOffset:null})})}
  return route.fulfill({status:503,contentType:'application/json',body:'{}'});
 });
 const page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof navTo==='function');
 await page.evaluate(()=>navTo('more'));
 const order=await page.evaluate(()=>[...document.querySelector('.zeno-more-v3').children].map(c=>c.className).join('|'));
 assert.equal(order,'zm-head|zm-pass|zm-group|zm-group|zm-giving|zm-foot','배치: '+order);
 const card=page.locator('[data-action="lost-pet-open"]');
 assert.equal(await card.innerText().then(t=>t.replace(/\s+/g,' ').trim()),'잃어버린 아이 찾기 실종된 아이를 등록하고 보호자들과 함께 찾아요.');
 assert.equal(await card.locator('svg.zm-chevron').count(),1,'화살표');
 for(const t of ['ZENO PASS','내 예약','로그인','보호소 건강검진 지원','서비스 안내'])assert.ok((await page.locator('.zeno-more-page').innerText()).includes(t),'기존 항목 '+t);
 await card.click();
 assert.equal(await page.evaluate(()=>state.page),'lost-pet');
 assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more','하단 탭은 더 보기 유지');
 await page.waitForSelector('.zl3-list-view .zl3-empty');
 assert.equal(await page.locator('.zl3 .zl3-bar h1').innerText(),'잃어버린 아이 찾기');
 assert.equal(await page.locator('.zl3 .mobile-logo,.zl3 .zeno-owner-top').count(),0,'ZENO 로고 없음');
 assert.equal(await page.locator('.zl3-empty').innerText(),'현재 찾고 있는 아이가 없어요.');
 assert.equal(await page.locator('.zl3-count').innerText(),'찾고 있는 아이 0');
 assert.ok(asked.some(q=>q.includes('kind=missing')),'실제 목록 요청');
 const links=await page.$$eval('.zl3-help a',as=>as.map(a=>[a.querySelector('strong').textContent,a.getAttribute('href'),a.target]));
 assert.deepEqual(links,[['동물보호센터 문의','tel:0432012298',''],['공식 실종 신고 안내','https://www.animal.go.kr','_blank']]);
 assert.equal(await page.locator('.footer').count(),0,'병원 정보 안내 문구 없음');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'가로 넘침');
 const [popup]=await Promise.all([context.waitForEvent('page'),page.click('.zl3-help a[target="_blank"]')]);
 await popup.close();
 assert.equal(await page.evaluate(()=>state.page),'lost-pet','외부 링크 후 앱 화면 유지');
 await page.screenshot({path:`${shots}/lost-guide-${w}.png`,fullPage:true});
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
 console.log('ok',w);
 await context.close();
}
await browser.close();
