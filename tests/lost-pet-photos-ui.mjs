// '잃어버린 아이 찾기' 보호센터 공고(공공데이터) 사진 영역 화면 검증 — 2026-12-03 v3에서 '보호 중인 아이' 탭 아래로 이동 (가짜 API 응답, 외부 접속 없음)
// 실행: node tests/lost-pet-photos-ui.mjs  (playwright 필요, PLAYWRIGHT_REQUIRE_FROM으로 위치 지정 가능)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
let chromium;
try{({chromium}=await import('playwright'));}
catch{({chromium}=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM||import.meta.url)('playwright'));}
const html=fs.readFileSync(fileURLToPath(new URL('../owner.html',import.meta.url)),'utf8');
// 테스트용 그림: 저장소에 있는 사료 사진을 동물 사진 자리에 사용 (실제 동물 사진 아님)
const img=fs.readFileSync(fileURLToPath(new URL('../images/feeds/acana-cat-bountiful-catch.webp',import.meta.url)));
const shots=process.env.SCREENSHOT_DIR||'screenshots';fs.mkdirSync(shots,{recursive:true});
const items=Array.from({length:8},(_,i)=>({id:'4434000'+i,photo:i===3||i===1?'/api/public/lost-pets/photo?u=broken':'/api/public/lost-pets/photo?u=ok'+i,photos:i===1?['/api/public/lost-pets/photo?u=broken','/api/public/lost-pets/photo?u=broken2','/api/public/lost-pets/photo?u=ok1']:undefined,species:i%2?'고양이':'개',kind:i%2?'코리안 숏헤어':'믹스견',sex:i%2?'암컷':'수컷',age:'2024(년생)',foundAt:'2026.11.'+(29-i),place:'청주시 흥덕구 복대동',noticeEnd:'2026.12.10',care:'청주시반려동물보호센터'}));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
for(const scenario of ['ok','off','error','empty']){
 const context=await browser.newContext({viewport:{width:360,height:780},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 await context.route(/^https:\/\//,r=>r.fulfill({status:200,contentType:'text/html',body:''}));
 await context.route('http://zeno.test/**',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/owner')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
  if(u.pathname==='/api/public/lost-pets'){
   const body=scenario==='ok'?{ok:true,items}:scenario==='empty'?{ok:true,items:[]}:scenario==='off'?{ok:false,reason:'not-configured',items:[]}:{ok:false,reason:'upstream',items:[]};
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  }
  if(u.pathname==='/api/lost/posts')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,total:0,items:[],nextOffset:null})});
  if(u.pathname==='/api/public/lost-pets/photo')return /^broken/.test(u.searchParams.get('u'))?route.fulfill({status:404,body:''}):route.fulfill({status:200,contentType:'image/webp',body:img});
  return route.fulfill({status:503,contentType:'application/json',body:'{}'});
 });
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof navTo==='function');
 await page.evaluate(()=>navTo('more'));
 await page.click('[data-action="lost-pet-open"]');
 // 2026-12-03 v3: 공공데이터 보호 동물은 '보호 중인 아이' 탭 아래 '청주시 보호센터 공고'로 표시
 await page.click('.zl3-tab[data-value="protecting"]');
 await page.waitForFunction(()=>!['idle','loading'].includes(zenoLostPets.status));
 const sec=page.locator('.zl3-shelter');
 if(scenario==='ok'){
  await page.waitForSelector('.zl3-shelter .zeno-lost-pet');
  assert.equal(await page.locator('.zl3-shelter .zeno-lost-pet').count(),8,'공고 8건');
  const row=await page.$eval('.zl3-shelter .zeno-lost-pet',li=>{const ph=li.querySelector('.zl3-photo').getBoundingClientRect();return {w:ph.width,h:ph.height,href:li.querySelector('a').getAttribute('href'),t:li.innerText.replace(/\s+/g,' ').trim()}});
  assert.equal(row.w,80);assert.equal(row.h,80);
  assert.equal(row.href,'https://www.animal.go.kr/front/awtis/public/publicList.do');
  assert.ok(row.t.startsWith('보호센터 믹스견')&&row.t.includes('2026.11.29 발견'),'행 '+row.t);
  // 앞 주소 두 개가 실패해도 다음 주소로 사진이 나옴, 모두 실패하면 '사진 없음'
  await page.waitForFunction(()=>{const i=document.querySelectorAll('.zl3-shelter .zeno-lost-pet')[1].querySelector('img');return i&&i.complete&&i.naturalWidth>0&&i.src.endsWith('ok1')});
  await page.locator('.zl3-shelter .zeno-lost-pet').nth(3).scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelectorAll('.zl3-shelter .zeno-lost-pet-nophoto').length===1,null,{timeout:10000});
  // 동물 필터: 고양이만
  await page.selectOption('[data-zl-filter="species"]','cat');
  await page.waitForFunction(()=>document.querySelectorAll('.zl3-shelter .zeno-lost-pet').length===4);
  // 청주가 아닌 지역을 고르면 청주 공고는 숨김
  await page.selectOption('[data-zl-filter="region"]','서울특별시');
  await page.waitForFunction(()=>!document.querySelector('.zl3-shelter'));
  await page.selectOption('[data-zl-filter="region"]','');await page.selectOption('[data-zl-filter="species"]','');
  await page.waitForSelector('.zl3-shelter .zeno-lost-pet');
  await page.screenshot({path:`${shots}/lost-photos-360.png`,fullPage:true});
 }
 if(scenario==='off')assert.equal(await sec.count(),0,'키가 없으면 공고 영역 없음');
 if(scenario==='error')assert.match(await sec.innerText(),/보호센터 공고를 불러오지 못했어요/);
 if(scenario==='empty')assert.match(await sec.innerText(),/공고된 아이가 없어요/);
 // 공통: 하단 안내(보호센터 전화·공식 실종 신고) 유지, 가로 넘침 없음
 assert.equal(await page.locator('.zl3-help a').count(),2);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'가로 넘침');
 assert.deepEqual(errors,[]);
 console.log('ok',scenario);
 await context.close();
}
await browser.close();
