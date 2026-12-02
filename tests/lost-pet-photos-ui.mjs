// '잃어버린 아이 찾기' 보호 동물 사진 영역 화면 검증 (가짜 API 응답, 외부 접속 없음)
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
const items=Array.from({length:8},(_,i)=>({id:'4434000'+i,photo:i===3?'/api/public/lost-pets/photo?u=broken':'/api/public/lost-pets/photo?u=ok'+i,species:i%2?'고양이':'개',kind:i%2?'코리안 숏헤어':'믹스견',sex:i%2?'암컷':'수컷',age:'2024(년생)',foundAt:'2026.11.'+(29-i),place:'청주시 흥덕구 복대동',noticeEnd:'2026.12.10',care:'청주시반려동물보호센터'}));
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
  if(u.pathname==='/api/public/lost-pets/photo')return u.searchParams.get('u')==='broken'?route.fulfill({status:404,body:''}):route.fulfill({status:200,contentType:'image/webp',body:img});
  return route.fulfill({status:503,contentType:'application/json',body:'{}'});
 });
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof navTo==='function');
 await page.evaluate(()=>navTo('more'));
 await page.click('[data-action="lost-pet-open"]');
 await page.waitForFunction(()=>!['idle','loading'].includes(zenoLostPets.status));
 const step1=page.locator('.zeno-lost-step').first();
 if(scenario==='ok'){
  await page.waitForSelector('.zeno-lost-pet');
  assert.equal(await page.locator('.zeno-lost-pet').count(),6,'처음에는 6마리');
  assert.match(await step1.innerText(),/최근 발견 순 · 8마리/);
  await page.waitForFunction(()=>document.querySelectorAll('.zeno-lost-pet .zeno-lost-pet-nophoto').length===1);
  await page.screenshot({path:`${shots}/lost-photos-360.png`,fullPage:true});
  await page.click('[data-action="lost-pet-more"]');
  assert.equal(await page.locator('.zeno-lost-pet').count(),8,'모두 보기');
  assert.equal(await page.locator('[data-action="lost-pet-more"]').innerText(),'접기');
 }
 if(scenario==='off')assert.equal(await step1.locator('.zeno-lost-pets,.zeno-lost-photos-note').count(),0,'키가 없으면 기존 화면 그대로');
 if(scenario==='error')assert.match(await step1.innerText(),/사진을 불러오지 못했어요/);
 if(scenario==='empty')assert.match(await step1.innerText(),/보호 동물이 없어요/);
 // 공통: 기존 버튼 3개 유지, 가로 넘침 없음
 assert.equal(await page.locator('.zeno-lost-page a.zeno-lost-btn').count(),3);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'가로 넘침');
 assert.deepEqual(errors,[]);
 console.log('ok',scenario);
 await context.close();
}
await browser.close();
